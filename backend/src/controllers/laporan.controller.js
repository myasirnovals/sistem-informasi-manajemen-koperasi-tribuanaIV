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

    // Omzet Penjualan Kasir (Total, Cash, Kredit, Grosir, Swalayan)
    const [penjualan] = await db.execute(`
      SELECT 
        SUM(total_bayar) as total_omzet,
        SUM(CASE WHEN metode_pembayaran = 'Cash' THEN total_bayar ELSE 0 END) as total_cash,
        SUM(CASE WHEN metode_pembayaran = 'Kredit' THEN total_bayar ELSE 0 END) as total_kredit,
        SUM(CASE WHEN jenis_transaksi = 'Swalayan' THEN total_bayar ELSE 0 END) as total_swalayan,
        SUM(CASE WHEN jenis_transaksi = 'Grosir' THEN total_bayar ELSE 0 END) as total_grosir,
        COUNT(id_transaksi) as total_transaksi
      FROM Transaksi 
      WHERE DATE(waktu_transaksi) = ? AND total_bayar > 0
    `, [tanggal]);

    // Rincian transaksi hari ini
    const [transaksiRows] = await db.execute(`
      SELECT t.id_transaksi, t.waktu_transaksi, t.total_bayar, t.metode_pembayaran, t.jenis_transaksi,
             p.nama_pengguna as nama_kasir, a.nama as nama_anggota
      FROM Transaksi t
      LEFT JOIN Pengguna p ON t.id_pengguna = p.id_pengguna
      LEFT JOIN Anggota a ON t.nrp = a.nrp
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
      WHERE DATE(waktu_transaksi) >= ? AND DATE(waktu_transaksi) <= ? AND total_bayar > 0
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
      WHERE DATE(waktu_transaksi) >= ? AND DATE(waktu_transaksi) <= ? AND total_bayar > 0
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

// POST /api/laporan/shu
const getLaporanSHU = async (req, res) => {
  try {
    const { 
      total_shu = 494582400,
      porsi_simpanan = 50, 
      porsi_belanja = 25, 
      porsi_bagi_rata = 25 
    } = req.body;

    // 1. Fetch Anggota Aktif
    const [anggotaRows] = await db.execute(`
      SELECT nrp, nama, pangkat
      FROM Anggota
      WHERE is_active = 1
    `);

    // 2. Fetch Riwayat Belanja per Anggota
    const [belanjaRows] = await db.execute(`
      SELECT nrp, SUM(total_bayar) as total_belanja
      FROM Transaksi
      WHERE nrp IS NOT NULL AND total_bayar > 0
      GROUP BY nrp
    `);

    // Map total_belanja per NRP
    const mapBelanja = {};
    let jumlahPembelianAnggota = 0;
    belanjaRows.forEach(row => {
      const bayar = parseFloat(row.total_belanja);
      mapBelanja[row.nrp] = bayar;
      jumlahPembelianAnggota += bayar;
    });

    // 3. Hitung Total Alokasi (Jumlah Jasa)
    const totalSHUDistribusi = parseFloat(total_shu) || 494582400;
    
    // Sesuai request, fitur simpanan ditunda sehingga jasa simpanan diset ke 0
    // const jasaSimpananTotal = totalSHUDistribusi * (parseFloat(porsi_simpanan) / 100);
    const jasaBelanjaTotal = totalSHUDistribusi * (parseFloat(porsi_belanja) / 100);
    const jasaBagiRataTotal = totalSHUDistribusi * (parseFloat(porsi_bagi_rata) / 100);

    const jumlahAnggotaKoperasi = anggotaRows.length || 1;

    const jasaBagiRataPerOrang = jasaBagiRataTotal / jumlahAnggotaKoperasi;

    const simulasiAnggota = anggotaRows.map(anggota => {
      const jumlahSimpanan = 0; // Fitur simpanan ditunda
      const jumlahBelanjaan = mapBelanja[anggota.nrp] || 0;
      
      const shuSimpanan = 0; // Fitur simpanan ditunda
        
      const shuBelanja = jumlahPembelianAnggota > 0 
        ? (jumlahBelanjaan * jasaBelanjaTotal) / jumlahPembelianAnggota 
        : 0;
        
      const shuBagiRata = jasaBagiRataPerOrang;
      
      const jumlahJasa = shuSimpanan + shuBelanja + shuBagiRata;

      return {
        nrp: anggota.nrp,
        nama: anggota.nama,
        pangkat: anggota.pangkat || '-',
        simpanan: jumlahSimpanan,
        belanja: jumlahBelanjaan,
        shu_simpanan: shuSimpanan,
        shu_belanja: shuBelanja,
        shu_bagirata: shuBagiRata,
        total_diterima: jumlahJasa
      };
    });

    simulasiAnggota.sort((a, b) => b.total_diterima - a.total_diterima);

    res.status(200).json(simulasiAnggota);

  } catch (error) {
    console.error('Error calculating SHU:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

module.exports = {
  getLaporanHarian,
  getLaporanBulanan,
  getLaporanTahunan,
  getLaporanSHU
};
