const db = require('../config/db');

const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const pad2 = (num) => String(num).padStart(2, '0');

const isValidIsoDate = (dateStr) => {
  if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
};

const calcMarginPct = (keuntungan, omzet) => (
  omzet > 0 ? Number(((keuntungan / omzet) * 100).toFixed(2)) : 0
);

/**
 * Resolve date range for monthly report from `?bulan=&tahun=` or `?startDate=&endDate=`.
 * @param {object} query
 * @returns {{ error?: string, startDate?: string, endDate?: string, bulan?: number, tahun?: number }}
 */
const resolveBulananRange = (query = {}) => {
  const now = new Date();

  if (query.bulan !== undefined || query.tahun !== undefined) {
    const bulan = query.bulan !== undefined ? Number(query.bulan) : (now.getMonth() + 1);
    const tahun = query.tahun !== undefined ? Number(query.tahun) : now.getFullYear();

    if (!Number.isInteger(bulan) || bulan < 1 || bulan > 12) {
      return { error: 'Parameter bulan harus berupa angka 1 sampai 12' };
    }
    if (!Number.isInteger(tahun) || tahun < 1900 || tahun > 2100) {
      return { error: 'Parameter tahun tidak valid' };
    }

    const lastDay = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
    return {
      bulan,
      tahun,
      startDate: `${tahun}-${pad2(bulan)}-01`,
      endDate: `${tahun}-${pad2(bulan)}-${pad2(lastDay)}`
    };
  }

  if (query.startDate !== undefined || query.endDate !== undefined) {
    const { startDate, endDate } = query;
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
      return { error: 'Rentang tanggal startDate dan endDate tidak valid' };
    }
    const [y, m] = startDate.split('-').map(Number);
    return { bulan: m, tahun: y, startDate, endDate };
  }

  const tahun = now.getFullYear();
  const bulan = now.getMonth() + 1;
  const lastDay = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate();
  return {
    bulan,
    tahun,
    startDate: `${tahun}-${pad2(bulan)}-01`,
    endDate: `${tahun}-${pad2(bulan)}-${pad2(lastDay)}`
  };
};

/**
 * Resolve date range for annual report from `?tahun=` or `?startDate=&endDate=`.
 * @param {object} query
 * @returns {{ error?: string, startDate?: string, endDate?: string, tahun?: number }}
 */
const resolveTahunanRange = (query = {}) => {
  const now = new Date();

  if (query.tahun !== undefined) {
    const tahun = Number(query.tahun);
    if (!Number.isInteger(tahun) || tahun < 1900 || tahun > 2100) {
      return { error: 'Parameter tahun tidak valid' };
    }
    return {
      tahun,
      startDate: `${tahun}-01-01`,
      endDate: `${tahun}-12-31`
    };
  }

  if (query.startDate !== undefined || query.endDate !== undefined) {
    const { startDate, endDate } = query;
    if (!isValidIsoDate(startDate) || !isValidIsoDate(endDate) || startDate > endDate) {
      return { error: 'Rentang tanggal startDate dan endDate tidak valid' };
    }
    return {
      tahun: Number(startDate.slice(0, 4)),
      startDate,
      endDate
    };
  }

  const tahun = now.getFullYear();
  return {
    tahun,
    startDate: `${tahun}-01-01`,
    endDate: `${tahun}-12-31`
  };
};

/**
 * Aggregate overall summary metrics from grouped sales & purchase rows.
 */
const buildSummaryTotals = (penjualanRows, pembelianRows) => {
  const summary = {
    total_omzet: 0,
    total_keuntungan: 0,
    total_margin_laba: 0,
    persentase_margin: 0,
    total_pengeluaran: 0,
    laba_bersih_arus_kas: 0,
    total_cash: 0,
    total_kredit: 0,
    total_swalayan: 0,
    total_grosir: 0,
    total_beli_cash: 0,
    total_beli_kredit: 0,
    total_transaksi: 0
  };

  for (const row of penjualanRows) {
    summary.total_omzet += parseFloat(row.total_omzet || 0);
    summary.total_keuntungan += parseFloat(row.total_keuntungan || 0);
    summary.total_cash += parseFloat(row.total_cash || 0);
    summary.total_kredit += parseFloat(row.total_kredit || 0);
    summary.total_swalayan += parseFloat(row.total_swalayan || 0);
    summary.total_grosir += parseFloat(row.total_grosir || 0);
    summary.total_transaksi += parseInt(row.jumlah_transaksi || 0, 10);
  }

  for (const row of pembelianRows) {
    summary.total_pengeluaran += parseFloat(row.total_pengeluaran || 0);
    summary.total_beli_cash += parseFloat(row.total_beli_cash || 0);
    summary.total_beli_kredit += parseFloat(row.total_beli_kredit || 0);
  }

  summary.total_margin_laba = summary.total_keuntungan;
  summary.persentase_margin = calcMarginPct(summary.total_keuntungan, summary.total_omzet);
  summary.laba_bersih_arus_kas = summary.total_omzet - summary.total_pengeluaran;

  return summary;
};

/**
 * Build continuous daily trend series (e.g. day 1..31) with zero-filled days.
 */
const buildDailyTrend = (startDate, endDate, penjualanPerHari, pembelianPerHari) => {
  const jualMap = new Map(penjualanPerHari.map((r) => [r.tanggal, r]));
  const beliMap = new Map(pembelianPerHari.map((r) => [r.tanggal, r]));

  const [sy, sm, sd] = startDate.split('-').map(Number);
  const [ey, em, ed] = endDate.split('-').map(Number);
  const cursor = new Date(Date.UTC(sy, sm - 1, sd));
  const end = new Date(Date.UTC(ey, em - 1, ed));

  const trend = [];
  while (cursor <= end) {
    const y = cursor.getUTCFullYear();
    const m = pad2(cursor.getUTCMonth() + 1);
    const d = pad2(cursor.getUTCDate());
    const dateKey = `${y}-${m}-${d}`;
    const jual = jualMap.get(dateKey) || {};
    const beli = beliMap.get(dateKey) || {};

    const omzet = parseFloat(jual.total_omzet || 0);
    const keuntungan = parseFloat(jual.total_keuntungan || 0);

    trend.push({
      tanggal: dateKey,
      hari: cursor.getUTCDate(),
      total_omzet: omzet,
      total_keuntungan: keuntungan,
      margin_laba: keuntungan,
      persentase_margin: calcMarginPct(keuntungan, omzet),
      total_cash: parseFloat(jual.total_cash || 0),
      total_kredit: parseFloat(jual.total_kredit || 0),
      total_swalayan: parseFloat(jual.total_swalayan || 0),
      total_grosir: parseFloat(jual.total_grosir || 0),
      total_pengeluaran: parseFloat(beli.total_pengeluaran || 0),
      total_beli_cash: parseFloat(beli.total_beli_cash || 0),
      total_beli_kredit: parseFloat(beli.total_beli_kredit || 0),
      jumlah_transaksi: parseInt(jual.jumlah_transaksi || 0, 10)
    });

    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return trend;
};

/**
 * Build continuous monthly trend series (01..12) across the requested date range.
 */
const buildMonthlyTrend = (startDate, endDate, penjualanPerBulan, pembelianPerBulan) => {
  const jualMap = new Map(penjualanPerBulan.map((r) => [r.bulan, r]));
  const beliMap = new Map(pembelianPerBulan.map((r) => [r.bulan, r]));

  const [sy, sm] = startDate.split('-').map(Number);
  const [ey, em] = endDate.split('-').map(Number);
  const cursor = new Date(Date.UTC(sy, sm - 1, 1));
  const end = new Date(Date.UTC(ey, em - 1, 1));

  const trend = [];
  while (cursor <= end) {
    const y = cursor.getUTCFullYear();
    const mIdx = cursor.getUTCMonth();
    const monthKey = `${y}-${pad2(mIdx + 1)}`;
    const jual = jualMap.get(monthKey) || {};
    const beli = beliMap.get(monthKey) || {};

    const omzet = parseFloat(jual.total_omzet || 0);
    const keuntungan = parseFloat(jual.total_keuntungan || 0);

    trend.push({
      bulan: monthKey,
      bulan_angka: mIdx + 1,
      nama_bulan: NAMA_BULAN[mIdx],
      total_omzet: omzet,
      total_keuntungan: keuntungan,
      margin_laba: keuntungan,
      persentase_margin: calcMarginPct(keuntungan, omzet),
      total_cash: parseFloat(jual.total_cash || 0),
      total_kredit: parseFloat(jual.total_kredit || 0),
      total_swalayan: parseFloat(jual.total_swalayan || 0),
      total_grosir: parseFloat(jual.total_grosir || 0),
      total_pengeluaran: parseFloat(beli.total_pengeluaran || 0),
      total_beli_cash: parseFloat(beli.total_beli_cash || 0),
      total_beli_kredit: parseFloat(beli.total_beli_kredit || 0),
      jumlah_transaksi: parseInt(jual.jumlah_transaksi || 0, 10)
    });

    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return trend;
};

// GET /api/laporan/harian?tanggal=YYYY-MM-DD
const getLaporanHarian = async (req, res) => {
  try {
    let { tanggal } = req.query;
    if (!tanggal) {
      // Default to today (YYYY-MM-DD local time)
      const now = new Date();
      now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      tanggal = now.toISOString().split('T')[0];
    }

    // Omzet Penjualan Kasir (Total, Cash, Kredit, Voucher, Uang Laci, Grosir, Swalayan)
    const [penjualan] = await db.execute(`
      SELECT 
        SUM(total_bayar) as total_omzet,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_bayar ELSE 0 END) as total_cash,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN GREATEST(0, total_bayar - COALESCE(dibayar_voucher, 0)) ELSE 0 END) as uang_seharusnya_di_laci,
        SUM(COALESCE(dibayar_voucher, 0)) as total_voucher,
        SUM(CASE WHEN metode_pembayaran != 'Cash' THEN GREATEST(0, total_bayar - COALESCE(dibayar_voucher, 0)) ELSE 0 END) as total_kredit,
        SUM(CASE WHEN jenis_transaksi = 'Swalayan' THEN total_bayar ELSE 0 END) as total_swalayan,
        SUM(CASE WHEN jenis_transaksi = 'Grosir' THEN total_bayar ELSE 0 END) as total_grosir,
        COUNT(id_transaksi) as total_transaksi
      FROM transaksi 
      WHERE DATE(waktu_transaksi) = ? AND COALESCE(status, 'Selesai') != 'Dibatalkan' AND total_bayar > 0
    `, [tanggal]);

    // Rincian transaksi hari ini
    const [transaksiRows] = await db.execute(`
      SELECT t.id_transaksi, t.waktu_transaksi, t.total_bayar, t.dibayar_voucher, t.metode_pembayaran, t.jenis_transaksi, t.status,
             p.nama_pengguna as nama_kasir, a.nama as nama_anggota
      FROM transaksi t
      LEFT JOIN pengguna p ON t.id_pengguna = p.id_pengguna
      LEFT JOIN anggota a ON t.nrp = a.nrp
      WHERE DATE(t.waktu_transaksi) = ?
      ORDER BY t.waktu_transaksi DESC
    `, [tanggal]);

    // Pengeluaran Pembelian (Belanja Gudang)
    const [pembelian] = await db.execute(`
      SELECT 
        SUM(total_biaya) as total_pengeluaran,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_biaya ELSE 0 END) as total_beli_cash,
        SUM(CASE WHEN metode_pembayaran = 'Tempo' THEN total_biaya ELSE 0 END) as total_beli_kredit
      FROM pembelian
      WHERE DATE(waktu_pembelian) = ? AND status != 'Batal'
    `, [tanggal]);

    // Uang Fisik Kasir (Omzet Cash hari ini, belum dikurangi pembelian jika kasirnya beda, tapi kita gabung infonya)
    // Asumsi: Balancing fisik kasir fokus ke \`total_cash\` penjualan.

    res.status(200).json({
      tanggal,
      ringkasan: {
        penjualan: penjualan[0],
        pembelian: pembelian[0]
      },
      rincian_transaksi: transaksiRows
    });

  } catch (error) {
    console.error('Error fetching laporan harian:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// GET /api/laporan/bulanan?bulan=MM&tahun=YYYY (atau ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD)
const getLaporanBulanan = async (req, res) => {
  try {
    const range = resolveBulananRange(req.query);
    if (range.error) {
      return res.status(400).json({ message: range.error });
    }
    const { startDate, endDate, bulan, tahun } = range;

    // Rekap Penjualan per hari (termasuk margin laba & breakdown unit pertokoan)
    const [penjualanPerHari] = await db.execute(`
      SELECT 
        DATE_FORMAT(waktu_transaksi, '%Y-%m-%d') as tanggal,
        SUM(total_bayar) as total_omzet,
        SUM(COALESCE(total_keuntungan, 0)) as total_keuntungan,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_bayar ELSE 0 END) as total_cash,
        SUM(CASE WHEN metode_pembayaran = 'Kredit' THEN total_bayar ELSE 0 END) as total_kredit,
        SUM(CASE WHEN jenis_transaksi = 'Swalayan' THEN total_bayar ELSE 0 END) as total_swalayan,
        SUM(CASE WHEN jenis_transaksi = 'Grosir' THEN total_bayar ELSE 0 END) as total_grosir,
        COUNT(id_transaksi) as jumlah_transaksi
      FROM transaksi
      WHERE DATE(waktu_transaksi) >= ? AND DATE(waktu_transaksi) <= ? AND COALESCE(status, 'Selesai') != 'Dibatalkan' AND total_bayar > 0
      GROUP BY tanggal
      ORDER BY tanggal ASC
    `, [startDate, endDate]);

    // Rekap Pembelian per hari
    const [pembelianPerHari] = await db.execute(`
      SELECT 
        DATE_FORMAT(waktu_pembelian, '%Y-%m-%d') as tanggal,
        SUM(total_biaya) as total_pengeluaran,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_biaya ELSE 0 END) as total_beli_cash,
        SUM(CASE WHEN metode_pembayaran = 'Tempo' THEN total_biaya ELSE 0 END) as total_beli_kredit
      FROM pembelian
      WHERE DATE(waktu_pembelian) >= ? AND DATE(waktu_pembelian) <= ? AND status != 'Batal'
      GROUP BY tanggal
      ORDER BY tanggal ASC
    `, [startDate, endDate]);

    const tren_harian = buildDailyTrend(startDate, endDate, penjualanPerHari, pembelianPerHari);
    const ringkasan = buildSummaryTotals(penjualanPerHari, pembelianPerHari);

    res.status(200).json({
      periode: { bulan, tahun, nama_bulan: NAMA_BULAN[bulan - 1], startDate, endDate },
      ringkasan,
      tren_harian,
      penjualan: penjualanPerHari,
      pembelian: pembelianPerHari
    });

  } catch (error) {
    console.error('Error fetching laporan bulanan:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// GET /api/laporan/tahunan?tahun=YYYY (atau ?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD)
const getLaporanTahunan = async (req, res) => {
  try {
    const range = resolveTahunanRange(req.query);
    if (range.error) {
      return res.status(400).json({ message: range.error });
    }
    const { startDate, endDate, tahun } = range;

    // Rekap Penjualan per bulan (termasuk margin laba & breakdown unit pertokoan)
    const [penjualanPerBulan] = await db.execute(`
      SELECT 
        DATE_FORMAT(waktu_transaksi, '%Y-%m') as bulan,
        SUM(total_bayar) as total_omzet,
        SUM(COALESCE(total_keuntungan, 0)) as total_keuntungan,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_bayar ELSE 0 END) as total_cash,
        SUM(CASE WHEN metode_pembayaran = 'Kredit' THEN total_bayar ELSE 0 END) as total_kredit,
        SUM(CASE WHEN jenis_transaksi = 'Swalayan' THEN total_bayar ELSE 0 END) as total_swalayan,
        SUM(CASE WHEN jenis_transaksi = 'Grosir' THEN total_bayar ELSE 0 END) as total_grosir,
        COUNT(id_transaksi) as jumlah_transaksi
      FROM transaksi
      WHERE DATE(waktu_transaksi) >= ? AND DATE(waktu_transaksi) <= ? AND COALESCE(status, 'Selesai') != 'Dibatalkan' AND total_bayar > 0
      GROUP BY DATE_FORMAT(waktu_transaksi, '%Y-%m')
      ORDER BY bulan ASC
    `, [startDate, endDate]);

    // Rekap Pembelian per bulan
    const [pembelianPerBulan] = await db.execute(`
      SELECT 
        DATE_FORMAT(waktu_pembelian, '%Y-%m') as bulan,
        SUM(total_biaya) as total_pengeluaran,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_biaya ELSE 0 END) as total_beli_cash,
        SUM(CASE WHEN metode_pembayaran = 'Tempo' THEN total_biaya ELSE 0 END) as total_beli_kredit
      FROM pembelian
      WHERE DATE(waktu_pembelian) >= ? AND DATE(waktu_pembelian) <= ? AND status != 'Batal'
      GROUP BY DATE_FORMAT(waktu_pembelian, '%Y-%m')
      ORDER BY bulan ASC
    `, [startDate, endDate]);

    const tren_bulanan = buildMonthlyTrend(startDate, endDate, penjualanPerBulan, pembelianPerBulan);
    const ringkasan = buildSummaryTotals(penjualanPerBulan, pembelianPerBulan);

    res.status(200).json({
      periode: { tahun, startDate, endDate },
      ringkasan,
      tren_bulanan,
      penjualan: penjualanPerBulan,
      pembelian: pembelianPerBulan
    });

  } catch (error) {
    console.error('Error fetching laporan tahunan:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

/**
 * Resolve optional fiscal period filter (tahun or startDate/endDate) for SHU & member purchase history.
 */
const resolveOptionalPeriod = (input = {}) => {
  if (input.tahun === undefined && input.startDate === undefined && input.endDate === undefined) {
    return { startDate: null, endDate: null, tahun: null };
  }
  return resolveTahunanRange(input);
};

/**
 * Aggregate per-NRP spending metrics (Swalayan, Grosir, voucher usage, transaction count).
 */
const fetchMemberSpendingSummary = async ({ startDate, endDate, includeVoucher = true, nrp = null }) => {
  const whereClauses = ['nrp IS NOT NULL', "COALESCE(status, 'Selesai') != 'Dibatalkan'", 'total_bayar > 0'];
  const params = [];

  if (startDate && endDate) {
    whereClauses.push('DATE(waktu_transaksi) >= ? AND DATE(waktu_transaksi) <= ?');
    params.push(startDate, endDate);
  }
  if (nrp) {
    whereClauses.push('nrp = ?');
    params.push(String(nrp).trim());
  }

  const amountExpr = includeVoucher
    ? 'total_bayar'
    : 'GREATEST(0, total_bayar - COALESCE(dibayar_voucher, 0))';

  const [rows] = await db.execute(`
    SELECT
      nrp,
      SUM(${amountExpr}) AS total_belanja,
      SUM(CASE WHEN jenis_transaksi = 'Swalayan' THEN ${amountExpr} ELSE 0 END) AS belanja_swalayan,
      SUM(CASE WHEN jenis_transaksi = 'Grosir' THEN ${amountExpr} ELSE 0 END) AS belanja_grosir,
      SUM(COALESCE(dibayar_voucher, 0)) AS total_voucher_terpakai,
      COUNT(id_transaksi) AS jumlah_transaksi,
      MAX(waktu_transaksi) AS transaksi_terakhir
    FROM transaksi
    WHERE ${whereClauses.join(' AND ')}
    GROUP BY nrp
  `, params);

  const map = new Map();
  let totalBelanjaSemua = 0;
  let totalSwalayanSemua = 0;
  let totalGrosirSemua = 0;
  let totalVoucherSemua = 0;
  let totalTransaksiSemua = 0;

  for (const row of rows) {
    const belanja = parseFloat(row.total_belanja || 0);
    const swalayan = parseFloat(row.belanja_swalayan || 0);
    const grosir = parseFloat(row.belanja_grosir || 0);
    const voucher = parseFloat(row.total_voucher_terpakai || 0);
    const jumlah = parseInt(row.jumlah_transaksi || 0, 10);

    map.set(row.nrp, {
      total_belanja: belanja,
      belanja_swalayan: swalayan,
      belanja_grosir: grosir,
      total_voucher_terpakai: voucher,
      jumlah_transaksi: jumlah,
      transaksi_terakhir: row.transaksi_terakhir || null
    });

    totalBelanjaSemua += belanja;
    totalSwalayanSemua += swalayan;
    totalGrosirSemua += grosir;
    totalVoucherSemua += voucher;
    totalTransaksiSemua += jumlah;
  }

  return {
    map,
    totals: {
      total_belanja_anggota: totalBelanjaSemua,
      total_belanja_swalayan: totalSwalayanSemua,
      total_belanja_grosir: totalGrosirSemua,
      total_voucher_terpakai: totalVoucherSemua,
      total_transaksi: totalTransaksiSemua
    }
  };
};

// POST /api/laporan/shu
const getLaporanSHU = async (req, res) => {
  try {
    const {
      total_shu = 494582400,
      porsi_simpanan = 50,
      porsi_belanja = 25,
      porsi_bagi_rata = 25,
      tahun,
      startDate,
      endDate,
      include_voucher = true
    } = req.body || {};

    const period = resolveOptionalPeriod({ tahun, startDate, endDate });
    if (period.error) {
      return res.status(400).json({ message: period.error });
    }

    const totalSHUDistribusi = Number(total_shu);
    const pctSimpanan = Number(porsi_simpanan);
    const pctBelanja = Number(porsi_belanja);
    const pctBagiRata = Number(porsi_bagi_rata);

    if ([totalSHUDistribusi, pctSimpanan, pctBelanja, pctBagiRata].some((v) => Number.isNaN(v) || v < 0)) {
      return res.status(400).json({ message: 'Nilai alokasi dan persentase porsi SHU tidak boleh negatif' });
    }

    const totalPorsi = pctSimpanan + pctBelanja + pctBagiRata;
    if (Math.abs(totalPorsi - 100) > 0.01) {
      return res.status(400).json({ message: 'Total persentase porsi SHU (simpanan + belanja + bagi rata) harus 100%' });
    }

    // 1. Fetch Anggota Aktif beserta saldo simpanan
    const [anggotaRows] = await db.execute(`
      SELECT nrp, nama, pangkat, jenis_anggota, COALESCE(simpanan, 0) AS simpanan
      FROM anggota
      WHERE is_active = 1
    `);

    // 2. Fetch Riwayat Belanja per NRP
    const { map: belanjaMap, totals } = await fetchMemberSpendingSummary({
      startDate: period.startDate,
      endDate: period.endDate,
      includeVoucher: include_voucher !== false
    });

    const totalSimpananAnggota = anggotaRows.reduce((sum, a) => sum + parseFloat(a.simpanan || 0), 0);
    const jumlahPembelianAnggota = totals.total_belanja_anggota;
    const jumlahAnggotaKoperasi = anggotaRows.length || 1;

    // 3. Hitung Alokasi Pool SHU per Kategori Jasa
    const jasaSimpananTotal = totalSHUDistribusi * (pctSimpanan / 100);
    const jasaBelanjaTotal = totalSHUDistribusi * (pctBelanja / 100);
    const jasaBagiRataTotal = totalSHUDistribusi * (pctBagiRata / 100);
    const jasaBagiRataPerOrang = anggotaRows.length > 0 ? (jasaBagiRataTotal / jumlahAnggotaKoperasi) : 0;

    const simulasiAnggota = anggotaRows.map((anggota) => {
      const jumlahSimpanan = parseFloat(anggota.simpanan || 0);
      const spending = belanjaMap.get(anggota.nrp) || {
        total_belanja: 0,
        belanja_swalayan: 0,
        belanja_grosir: 0,
        total_voucher_terpakai: 0,
        jumlah_transaksi: 0
      };

      const shuSimpanan = totalSimpananAnggota > 0
        ? (jumlahSimpanan * jasaSimpananTotal) / totalSimpananAnggota
        : 0;

      const shuBelanja = jumlahPembelianAnggota > 0
        ? (spending.total_belanja * jasaBelanjaTotal) / jumlahPembelianAnggota
        : 0;

      const shuBagiRata = jasaBagiRataPerOrang;
      const jumlahJasa = shuSimpanan + shuBelanja + shuBagiRata;

      return {
        nrp: anggota.nrp,
        nama: anggota.nama,
        pangkat: anggota.pangkat || '-',
        jenis_anggota: anggota.jenis_anggota || 'Militer',
        simpanan: jumlahSimpanan,
        belanja: spending.total_belanja,
        belanja_swalayan: spending.belanja_swalayan,
        belanja_grosir: spending.belanja_grosir,
        total_voucher_terpakai: spending.total_voucher_terpakai,
        jumlah_transaksi: spending.jumlah_transaksi,
        shu_simpanan: shuSimpanan,
        shu_belanja: shuBelanja,
        shu_bagirata: shuBagiRata,
        total_diterima: jumlahJasa,
        persentase_shu: totalSHUDistribusi > 0
          ? Number(((jumlahJasa / totalSHUDistribusi) * 100).toFixed(4))
          : 0
      };
    });

    simulasiAnggota.sort((a, b) => b.total_diterima - a.total_diterima);

    res.status(200).json(simulasiAnggota);

  } catch (error) {
    console.error('Error calculating SHU:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// GET /api/laporan/riwayat-belanja-anggota?nrp=&tahun=&startDate=&endDate=&jenis_anggota=
const getRiwayatBelanjaAnggota = async (req, res) => {
  try {
    const { nrp, tahun, startDate, endDate, jenis_anggota } = req.query;
    const period = resolveOptionalPeriod({ tahun, startDate, endDate });
    if (period.error) {
      return res.status(400).json({ message: period.error });
    }

    const memberWhere = ['is_active = 1'];
    const memberParams = [];
    if (nrp) {
      memberWhere.push('nrp = ?');
      memberParams.push(String(nrp).trim());
    }
    if (jenis_anggota && jenis_anggota !== 'Semua') {
      memberWhere.push('jenis_anggota = ?');
      memberParams.push(String(jenis_anggota).trim());
    }

    const [anggotaRows] = await db.execute(
      `SELECT nrp, nama, pangkat, jenis_anggota, COALESCE(simpanan, 0) AS simpanan
       FROM anggota
       WHERE ${memberWhere.join(' AND ')}
       ORDER BY nama ASC`,
      memberParams
    );

    if (nrp && anggotaRows.length === 0) {
      return res.status(404).json({ message: 'Anggota dengan NRP tersebut tidak ditemukan' });
    }

    const { map: belanjaMap } = await fetchMemberSpendingSummary({
      startDate: period.startDate,
      endDate: period.endDate,
      includeVoucher: true,
      nrp
    });

    let totalSimpanan = 0;
    let totalBelanja = 0;
    let totalSwalayan = 0;
    let totalGrosir = 0;
    let totalVoucher = 0;
    let totalTransaksi = 0;

    const data = anggotaRows.map((a) => {
      const simpanan = parseFloat(a.simpanan || 0);
      const sp = belanjaMap.get(a.nrp) || {
        total_belanja: 0,
        belanja_swalayan: 0,
        belanja_grosir: 0,
        total_voucher_terpakai: 0,
        jumlah_transaksi: 0,
        transaksi_terakhir: null
      };

      totalSimpanan += simpanan;
      totalBelanja += sp.total_belanja;
      totalSwalayan += sp.belanja_swalayan;
      totalGrosir += sp.belanja_grosir;
      totalVoucher += sp.total_voucher_terpakai;
      totalTransaksi += sp.jumlah_transaksi;

      return {
        nrp: a.nrp,
        nama: a.nama,
        pangkat: a.pangkat || '-',
        jenis_anggota: a.jenis_anggota || 'Militer',
        simpanan,
        total_belanja: sp.total_belanja,
        belanja_swalayan: sp.belanja_swalayan,
        belanja_grosir: sp.belanja_grosir,
        total_voucher_terpakai: sp.total_voucher_terpakai,
        jumlah_transaksi: sp.jumlah_transaksi,
        transaksi_terakhir: sp.transaksi_terakhir
      };
    });

    data.sort((a, b) => b.total_belanja - a.total_belanja);

    let detail_transaksi = [];
    if (nrp) {
      const trxWhere = ['nrp = ?', "COALESCE(status, 'Selesai') != 'Dibatalkan'", 'total_bayar > 0'];
      const trxParams = [String(nrp).trim()];
      if (period.startDate && period.endDate) {
        trxWhere.push('DATE(waktu_transaksi) >= ? AND DATE(waktu_transaksi) <= ?');
        trxParams.push(period.startDate, period.endDate);
      }
      const [trxRows] = await db.execute(
        `SELECT id_transaksi, waktu_transaksi, jenis_transaksi, metode_pembayaran, total_bayar, COALESCE(dibayar_voucher, 0) AS dibayar_voucher
         FROM transaksi
         WHERE ${trxWhere.join(' AND ')}
         ORDER BY waktu_transaksi DESC`,
        trxParams
      );
      detail_transaksi = trxRows;
    }

    res.status(200).json({
      periode: period.startDate ? { tahun: period.tahun, startDate: period.startDate, endDate: period.endDate } : null,
      ringkasan: {
        total_anggota_aktif: data.length,
        total_simpanan_anggota: totalSimpanan,
        total_belanja_anggota: totalBelanja,
        total_belanja_swalayan: totalSwalayan,
        total_belanja_grosir: totalGrosir,
        total_voucher_terpakai: totalVoucher,
        total_transaksi: totalTransaksi
      },
      data,
      ...(nrp ? { detail_transaksi } : {})
    });
  } catch (error) {
    console.error('Error fetching riwayat belanja anggota:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

const getTodayLocalIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
};

const isCashierUser = async (user) => {
  if (!user || !user.id_role) return false;
  const [roles] = await db.execute('SELECT nama_role FROM role WHERE id_role = ?', [user.id_role]);
  const roleName = (roles[0]?.nama_role || '').toLowerCase();
  return roleName.includes('kasir');
};

/**
 * Query system sales & voucher summary for cash drawer reconciliation.
 */
const queryRekonsiliasiSummary = async (tanggal, idKasir = null) => {
  const whereClauses = ['DATE(waktu_transaksi) = ?', "COALESCE(status, 'Selesai') != 'Dibatalkan'", 'total_bayar > 0'];
  const params = [tanggal];

  if (idKasir !== null && idKasir !== undefined && idKasir !== '') {
    whereClauses.push('id_pengguna = ?');
    params.push(Number(idKasir));
  }

  const [rows] = await db.execute(`
    SELECT
      COALESCE(SUM(total_bayar), 0) AS total_omzet,
      COALESCE(SUM(CASE WHEN metode_pembayaran = 'Cash' THEN GREATEST(0, total_bayar - COALESCE(dibayar_voucher, 0)) ELSE 0 END), 0) AS total_transaksi_tunai,
      COALESCE(SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_bayar ELSE 0 END), 0) AS total_tunai_bruto,
      COALESCE(SUM(COALESCE(dibayar_voucher, 0)), 0) AS total_voucher,
      COALESCE(SUM(CASE WHEN metode_pembayaran != 'Cash' THEN GREATEST(0, total_bayar - COALESCE(dibayar_voucher, 0)) ELSE 0 END), 0) AS total_non_tunai,
      COALESCE(SUM(CASE WHEN jenis_transaksi = 'Swalayan' THEN total_bayar ELSE 0 END), 0) AS total_swalayan,
      COALESCE(SUM(CASE WHEN jenis_transaksi = 'Grosir' THEN total_bayar ELSE 0 END), 0) AS total_grosir,
      COUNT(id_transaksi) AS jumlah_transaksi
    FROM transaksi
    WHERE ${whereClauses.join(' AND ')}
  `, params);

  const row = rows[0] || {};
  return {
    total_omzet: parseFloat(row.total_omzet || 0),
    total_transaksi_tunai: parseFloat(row.total_transaksi_tunai || 0),
    total_tunai_bruto: parseFloat(row.total_tunai_bruto || 0),
    total_voucher: parseFloat(row.total_voucher || 0),
    total_non_tunai: parseFloat(row.total_non_tunai || 0),
    total_swalayan: parseFloat(row.total_swalayan || 0),
    total_grosir: parseFloat(row.total_grosir || 0),
    jumlah_transaksi: parseInt(row.jumlah_transaksi || 0, 10)
  };
};

// GET /api/laporan/rekonsiliasi-kas?tanggal=YYYY-MM-DD&id_kasir=&modal_awal=0
const getRekonsiliasiKas = async (req, res) => {
  try {
    const tanggal = req.query.tanggal || getTodayLocalIso();
    if (!isValidIsoDate(tanggal)) {
      return res.status(400).json({ message: 'Format tanggal harus YYYY-MM-DD' });
    }

    const modalAwal = Number(req.query.modal_awal || 0);
    if (Number.isNaN(modalAwal) || modalAwal < 0) {
      return res.status(400).json({ message: 'Nominal modal_awal tidak valid' });
    }

    const cashierOnly = await isCashierUser(req.user);
    const scopedKasirId = cashierOnly
      ? req.user.id_pengguna
      : (req.query.id_kasir ? Number(req.query.id_kasir) : null);

    const summary = await queryRekonsiliasiSummary(tanggal, scopedKasirId);
    const uangSeharusnyaDiLaci = Number((modalAwal + summary.total_transaksi_tunai).toFixed(2));

    const historyWhere = ['r.tanggal = ?'];
    const historyParams = [tanggal];
    if (scopedKasirId) {
      historyWhere.push('r.id_kasir = ?');
      historyParams.push(scopedKasirId);
    }

    const [riwayat] = await db.execute(`
      SELECT r.*, k.nama_pengguna AS nama_kasir, k.username AS username_kasir,
             v.nama_pengguna AS nama_verifikator
      FROM rekonsiliasi_kas r
      LEFT JOIN pengguna k ON r.id_kasir = k.id_pengguna
      LEFT JOIN pengguna v ON r.id_verifikator = v.id_pengguna
      WHERE ${historyWhere.join(' AND ')}
      ORDER BY r.created_at DESC, r.id_rekonsiliasi DESC
    `, historyParams);

    res.status(200).json({
      tanggal,
      id_kasir: scopedKasirId,
      ringkasan_kas: {
        ...summary,
        modal_awal: modalAwal,
        uang_seharusnya_di_laci: uangSeharusnyaDiLaci
      },
      riwayat_rekonsiliasi: riwayat
    });
  } catch (error) {
    console.error('Error fetching rekonsiliasi kas:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// POST /api/laporan/rekonsiliasi-kas
const submitRekonsiliasiKas = async (req, res) => {
  try {
    const {
      tanggal = getTodayLocalIso(),
      shift = 'Harian',
      uang_fisik,
      modal_awal = 0,
      id_kasir,
      catatan = null
    } = req.body || {};

    if (!isValidIsoDate(tanggal)) {
      return res.status(400).json({ message: 'Format tanggal harus YYYY-MM-DD' });
    }

    if (uang_fisik === undefined || uang_fisik === null || uang_fisik === '') {
      return res.status(400).json({ message: 'Nominal uang_fisik wajib diisi' });
    }

    const uangFisikNum = Number(uang_fisik);
    const modalAwalNum = Number(modal_awal || 0);
    if (Number.isNaN(uangFisikNum) || uangFisikNum < 0) {
      return res.status(400).json({ message: 'Nominal uang_fisik tidak boleh negatif' });
    }
    if (Number.isNaN(modalAwalNum) || modalAwalNum < 0) {
      return res.status(400).json({ message: 'Nominal modal_awal tidak boleh negatif' });
    }

    const cashierOnly = await isCashierUser(req.user);
    const targetKasirId = cashierOnly
      ? req.user.id_pengguna
      : Number(id_kasir || (req.user ? req.user.id_pengguna : 1));

    const summary = await queryRekonsiliasiSummary(tanggal, targetKasirId);
    const uangSistem = Number((modalAwalNum + summary.total_transaksi_tunai).toFixed(2));
    const selisih = Number((uangFisikNum - uangSistem).toFixed(2));
    const status = selisih === 0 ? 'Sesuai' : (selisih > 0 ? 'Lebih' : 'Kurang');

    const [result] = await db.execute(`
      INSERT INTO rekonsiliasi_kas (
        tanggal, shift, id_kasir, total_omzet, total_transaksi_tunai,
        total_voucher, total_non_tunai, modal_awal, uang_sistem,
        uang_fisik, selisih, status, status_verifikasi, catatan
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu Verifikasi', ?)
    `, [
      tanggal,
      String(shift || 'Harian').trim(),
      targetKasirId,
      summary.total_omzet,
      summary.total_transaksi_tunai,
      summary.total_voucher,
      summary.total_non_tunai,
      modalAwalNum,
      uangSistem,
      uangFisikNum,
      selisih,
      status,
      catatan ? String(catatan).trim() : null
    ]);

    res.status(201).json({
      message: 'Rekonsiliasi kas harian berhasil disimpan',
      data: {
        id_rekonsiliasi: result.insertId,
        tanggal,
        shift: String(shift || 'Harian').trim(),
        id_kasir: targetKasirId,
        ...summary,
        modal_awal: modalAwalNum,
        uang_sistem: uangSistem,
        uang_fisik: uangFisikNum,
        selisih,
        status,
        status_verifikasi: 'Menunggu Verifikasi',
        catatan: catatan ? String(catatan).trim() : null
      }
    });
  } catch (error) {
    console.error('Error submitting rekonsiliasi kas:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// PUT /api/laporan/rekonsiliasi-kas/:id/verifikasi
const verifikasiRekonsiliasiKas = async (req, res) => {
  try {
    const { id } = req.params;
    const { catatan } = req.body || {};
    const idVerifikator = req.user ? req.user.id_pengguna : null;

    const [existing] = await db.execute(
      'SELECT id_rekonsiliasi FROM rekonsiliasi_kas WHERE id_rekonsiliasi = ?',
      [id]
    );
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Data rekonsiliasi kas tidak ditemukan' });
    }

    await db.execute(`
      UPDATE rekonsiliasi_kas
      SET status_verifikasi = 'Terverifikasi',
          id_verifikator = ?,
          verified_at = NOW(),
          catatan = COALESCE(?, catatan)
      WHERE id_rekonsiliasi = ?
    `, [idVerifikator, catatan ? String(catatan).trim() : null, id]);

    res.status(200).json({
      message: 'Rekonsiliasi kas berhasil diverifikasi',
      id_rekonsiliasi: Number(id),
      status_verifikasi: 'Terverifikasi',
      id_verifikator: idVerifikator
    });
  } catch (error) {
    console.error('Error verifying rekonsiliasi kas:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

module.exports = {
  getLaporanHarian,
  getLaporanBulanan,
  getLaporanTahunan,
  getLaporanSHU,
  getRiwayatBelanjaAnggota,
  getRekonsiliasiKas,
  submitRekonsiliasiKas,
  verifikasiRekonsiliasiKas
};
