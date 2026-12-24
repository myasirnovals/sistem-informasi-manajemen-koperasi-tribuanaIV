import * as XLSX from 'xlsx';

export const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export const KOP_RESMI = {
  instansi: 'PRIMER KOPERASI KARTIKA TRIBUANA IV',
  subInstansi: 'PUSDIKLATPASSUS KOPASSUS — BATUJAJAR',
  alamat: 'Jl. Raya Tri Buana No. 4, Batujajar · Telp: (021) 12345678',
  ketuaLabel: 'Ketua',
  ketuaInstansi: 'Primer Koperasi Kartika Tribuana IV',
  urusanUsahaLabel: 'Urusan Usaha',
  kota: 'Batujajar',
};

const pad2 = (n) => String(n).padStart(2, '0');

export function formatTanggalIndo(dateInput = new Date()) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return '-';
  return `${dt.getDate()} ${NAMA_BULAN[dt.getMonth()]} ${dt.getFullYear()}`;
}

export function formatDateDDMMYYYY(isoDate) {
  if (!isoDate || typeof isoDate !== 'string') return '-';
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export function formatWaktuRingkas(dateString) {
  if (!dateString) return '-';
  const dt = new Date(dateString);
  if (Number.isNaN(dt.getTime())) return String(dateString);
  return `${pad2(dt.getDate())}-${pad2(dt.getMonth() + 1)}-${dt.getFullYear()} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

export function calcMarginPercent(keuntungan, omzet) {
  const o = Number(omzet || 0);
  const k = Number(keuntungan || 0);
  if (o <= 0) return 0;
  return Number(((k / o) * 100).toFixed(2));
}

/**
 * Normalize monthly API response into continuous daily rows (1..31) and KPI summary.
 * Uses backend `tren_harian` and `ringkasan` when present, with safe client fallback.
 * @param {object} apiData
 * @param {{ startDate?: string, endDate?: string, bulan?: number, tahun?: number }} [fallbackPeriod]
 */
export function normalizeBulananReport(apiData = {}, fallbackPeriod = {}) {
  const penjualanArr = Array.isArray(apiData.penjualan) ? apiData.penjualan : [];
  const pembelianArr = Array.isArray(apiData.pembelian) ? apiData.pembelian : [];

  let rows = [];
  if (Array.isArray(apiData.tren_harian) && apiData.tren_harian.length > 0) {
    rows = apiData.tren_harian.map((item) => {
      const omzet = Number(item.total_omzet || 0);
      const margin = Number(item.margin_laba ?? item.total_keuntungan ?? 0);
      return {
        tanggal: item.tanggal,
        hari: Number(item.hari || String(item.tanggal || '').slice(8, 10) || 0),
        omzet,
        margin_laba: margin,
        persentase_margin:
          item.persentase_margin !== undefined
            ? Number(item.persentase_margin)
            : calcMarginPercent(margin, omzet),
        cash_in: Number(item.total_cash || 0),
        kredit_in: Number(item.total_kredit || 0),
        swalayan: Number(item.total_swalayan || 0),
        grosir: Number(item.total_grosir || 0),
        pengeluaran: Number(item.total_pengeluaran || 0),
        cash_out: Number(item.total_beli_cash || 0),
        kredit_out: Number(item.total_beli_kredit || 0),
        jumlah_transaksi: Number(item.jumlah_transaksi || 0),
      };
    });
  } else if (fallbackPeriod.startDate && fallbackPeriod.endDate) {
    const [sy, sm, sd] = fallbackPeriod.startDate.split('-').map(Number);
    const [ey, em, ed] = fallbackPeriod.endDate.split('-').map(Number);
    const cursor = new Date(Date.UTC(sy, sm - 1, sd));
    const end = new Date(Date.UTC(ey, em - 1, ed));

    while (cursor <= end) {
      const dateStr = `${cursor.getUTCFullYear()}-${pad2(cursor.getUTCMonth() + 1)}-${pad2(cursor.getUTCDate())}`;
      const jual = penjualanArr.find((p) => p.tanggal === dateStr) || {};
      const beli = pembelianArr.find((p) => p.tanggal === dateStr) || {};
      const omzet = Number(jual.total_omzet || 0);
      const margin = Number(jual.total_keuntungan || 0);

      rows.push({
        tanggal: dateStr,
        hari: cursor.getUTCDate(),
        omzet,
        margin_laba: margin,
        persentase_margin: calcMarginPercent(margin, omzet),
        cash_in: Number(jual.total_cash || 0),
        kredit_in: Number(jual.total_kredit || 0),
        swalayan: Number(jual.total_swalayan || 0),
        grosir: Number(jual.total_grosir || 0),
        pengeluaran: Number(beli.total_pengeluaran || 0),
        cash_out: Number(beli.total_beli_cash || 0),
        kredit_out: Number(beli.total_beli_kredit || 0),
        jumlah_transaksi: Number(jual.jumlah_transaksi || 0),
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
  }

  const computedTotals = rows.reduce(
    (acc, r) => {
      acc.total_omzet += r.omzet;
      acc.total_margin_laba += r.margin_laba;
      acc.total_cash += r.cash_in;
      acc.total_kredit += r.kredit_in;
      acc.total_swalayan += r.swalayan;
      acc.total_grosir += r.grosir;
      acc.total_pengeluaran += r.pengeluaran;
      acc.total_beli_cash += r.cash_out;
      acc.total_beli_kredit += r.kredit_out;
      acc.total_transaksi += r.jumlah_transaksi;
      return acc;
    },
    {
      total_omzet: 0,
      total_margin_laba: 0,
      total_cash: 0,
      total_kredit: 0,
      total_swalayan: 0,
      total_grosir: 0,
      total_pengeluaran: 0,
      total_beli_cash: 0,
      total_beli_kredit: 0,
      total_transaksi: 0,
    }
  );

  const srcRingkasan = apiData.ringkasan || {};
  const totalOmzet = Number(srcRingkasan.total_omzet ?? computedTotals.total_omzet);
  const totalMargin = Number(
    srcRingkasan.total_margin_laba ?? srcRingkasan.total_keuntungan ?? computedTotals.total_margin_laba
  );
  const totalPengeluaran = Number(srcRingkasan.total_pengeluaran ?? computedTotals.total_pengeluaran);

  const ringkasan = {
    total_omzet: totalOmzet,
    total_keuntungan: totalMargin,
    total_margin_laba: totalMargin,
    persentase_margin:
      srcRingkasan.persentase_margin !== undefined
        ? Number(srcRingkasan.persentase_margin)
        : calcMarginPercent(totalMargin, totalOmzet),
    total_pengeluaran: totalPengeluaran,
    laba_bersih_arus_kas: Number(
      srcRingkasan.laba_bersih_arus_kas ?? (totalOmzet - totalPengeluaran)
    ),
    total_cash: Number(srcRingkasan.total_cash ?? computedTotals.total_cash),
    total_kredit: Number(srcRingkasan.total_kredit ?? computedTotals.total_kredit),
    total_swalayan: Number(srcRingkasan.total_swalayan ?? computedTotals.total_swalayan),
    total_grosir: Number(srcRingkasan.total_grosir ?? computedTotals.total_grosir),
    total_beli_cash: Number(srcRingkasan.total_beli_cash ?? computedTotals.total_beli_cash),
    total_beli_kredit: Number(srcRingkasan.total_beli_kredit ?? computedTotals.total_beli_kredit),
    total_transaksi: Number(srcRingkasan.total_transaksi ?? computedTotals.total_transaksi),
  };

  return {
    periode: apiData.periode || fallbackPeriod,
    ringkasan,
    rows,
  };
}

/**
 * Normalize annual API response into 12 monthly rows (Jan..Dec) and KPI summary.
 * @param {object} apiData
 * @param {{ startDate?: string, endDate?: string, tahun?: number }} [fallbackPeriod]
 */
export function normalizeTahunanReport(apiData = {}, fallbackPeriod = {}) {
  const penjualanArr = Array.isArray(apiData.penjualan) ? apiData.penjualan : [];
  const pembelianArr = Array.isArray(apiData.pembelian) ? apiData.pembelian : [];

  let rows = [];
  if (Array.isArray(apiData.tren_bulanan) && apiData.tren_bulanan.length > 0) {
    rows = apiData.tren_bulanan.map((item) => {
      const omzet = Number(item.total_omzet || 0);
      const margin = Number(item.margin_laba ?? item.total_keuntungan ?? 0);
      const tahunBagian = String(item.bulan || '').slice(0, 4);
      const namaBulan = item.nama_bulan || NAMA_BULAN[Number(item.bulan_angka || 1) - 1] || item.bulan;
      return {
        bulan_key: item.bulan,
        bulan_angka: Number(item.bulan_angka || String(item.bulan || '').slice(5, 7) || 0),
        bulan_nama: tahunBagian ? `${namaBulan} ${tahunBagian}` : namaBulan,
        bulan_singkat: String(namaBulan).slice(0, 3),
        omzet,
        margin_laba: margin,
        persentase_margin:
          item.persentase_margin !== undefined
            ? Number(item.persentase_margin)
            : calcMarginPercent(margin, omzet),
        swalayan: Number(item.total_swalayan || 0),
        grosir: Number(item.total_grosir || 0),
        cash_in: Number(item.total_cash || 0),
        kredit_in: Number(item.total_kredit || 0),
        pengeluaran: Number(item.total_pengeluaran || 0),
        jumlah_transaksi: Number(item.jumlah_transaksi || 0),
      };
    });
  } else if (fallbackPeriod.startDate && fallbackPeriod.endDate) {
    const [sy, sm] = fallbackPeriod.startDate.split('-').map(Number);
    const [ey, em] = fallbackPeriod.endDate.split('-').map(Number);
    const cursor = new Date(Date.UTC(sy, sm - 1, 1));
    const end = new Date(Date.UTC(ey, em - 1, 1));

    while (cursor <= end) {
      const y = cursor.getUTCFullYear();
      const mIdx = cursor.getUTCMonth();
      const monthStr = `${y}-${pad2(mIdx + 1)}`;
      const jual = penjualanArr.find((p) => p.bulan === monthStr) || {};
      const beli = pembelianArr.find((p) => p.bulan === monthStr) || {};
      const omzet = Number(jual.total_omzet || 0);
      const margin = Number(jual.total_keuntungan || 0);

      rows.push({
        bulan_key: monthStr,
        bulan_angka: mIdx + 1,
        bulan_nama: `${NAMA_BULAN[mIdx]} ${y}`,
        bulan_singkat: NAMA_BULAN[mIdx].slice(0, 3),
        omzet,
        margin_laba: margin,
        persentase_margin: calcMarginPercent(margin, omzet),
        swalayan: Number(jual.total_swalayan || 0),
        grosir: Number(jual.total_grosir || 0),
        cash_in: Number(jual.total_cash || 0),
        kredit_in: Number(jual.total_kredit || 0),
        pengeluaran: Number(beli.total_pengeluaran || 0),
        jumlah_transaksi: Number(jual.jumlah_transaksi || 0),
      });
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }

  const computedTotals = rows.reduce(
    (acc, r) => {
      acc.total_omzet += r.omzet;
      acc.total_margin_laba += r.margin_laba;
      acc.total_swalayan += r.swalayan;
      acc.total_grosir += r.grosir;
      acc.total_pengeluaran += r.pengeluaran;
      acc.total_transaksi += r.jumlah_transaksi;
      return acc;
    },
    {
      total_omzet: 0,
      total_margin_laba: 0,
      total_swalayan: 0,
      total_grosir: 0,
      total_pengeluaran: 0,
      total_transaksi: 0,
    }
  );

  const srcRingkasan = apiData.ringkasan || {};
  const totalOmzet = Number(srcRingkasan.total_omzet ?? computedTotals.total_omzet);
  const totalMargin = Number(
    srcRingkasan.total_margin_laba ?? srcRingkasan.total_keuntungan ?? computedTotals.total_margin_laba
  );
  const totalPengeluaran = Number(srcRingkasan.total_pengeluaran ?? computedTotals.total_pengeluaran);

  const ringkasan = {
    total_omzet: totalOmzet,
    total_keuntungan: totalMargin,
    total_margin_laba: totalMargin,
    persentase_margin:
      srcRingkasan.persentase_margin !== undefined
        ? Number(srcRingkasan.persentase_margin)
        : calcMarginPercent(totalMargin, totalOmzet),
    total_pengeluaran: totalPengeluaran,
    laba_bersih_arus_kas: Number(
      srcRingkasan.laba_bersih_arus_kas ?? (totalOmzet - totalPengeluaran)
    ),
    total_swalayan: Number(srcRingkasan.total_swalayan ?? computedTotals.total_swalayan),
    total_grosir: Number(srcRingkasan.total_grosir ?? computedTotals.total_grosir),
    total_transaksi: Number(srcRingkasan.total_transaksi ?? computedTotals.total_transaksi),
  };

  return {
    periode: apiData.periode || fallbackPeriod,
    ringkasan,
    rows,
  };
}

/**
 * Helper to create a worksheet with official Koperasi Tribuana IV header, body rows, and signature block.
 */
function buildOfficialWorksheet({
  judulLaporan,
  subJudul = '',
  periodeLabel = '',
  ringkasanRows = [],
  headers = [],
  dataRows = [],
  totalRow = null,
  colWidths = [],
  tanggalCetak = new Date(),
}) {
  const aoa = [
    [KOP_RESMI.instansi],
    [KOP_RESMI.subInstansi],
    [KOP_RESMI.alamat],
    [],
    [judulLaporan],
  ];
  if (subJudul) aoa.push([subJudul]);
  if (periodeLabel) aoa.push([`Periode : ${periodeLabel}`]);
  aoa.push([]);

  if (ringkasanRows.length > 0) {
    for (const r of ringkasanRows) {
      aoa.push(r);
    }
    aoa.push([]);
  }

  aoa.push(headers);
  for (const row of dataRows) {
    aoa.push(row);
  }
  if (totalRow) {
    aoa.push(totalRow);
  }

  // Official signature block
  const tglTTD = `${KOP_RESMI.kota}, ${formatTanggalIndo(tanggalCetak)}`;
  const rightColIdx = Math.max(3, headers.length - 2);
  const makeSigRow = (leftText, rightText = '') => {
    const arr = new Array(Math.max(headers.length, rightColIdx + 1)).fill('');
    arr[1] = leftText;
    if (rightText) arr[rightColIdx] = rightText;
    return arr;
  };

  aoa.push([]);
  aoa.push([]);
  aoa.push(makeSigRow('Mengetahui,', tglTTD));
  aoa.push(makeSigRow(KOP_RESMI.ketuaInstansi, KOP_RESMI.urusanUsahaLabel));
  aoa.push(makeSigRow(KOP_RESMI.ketuaLabel, ''));
  aoa.push([]);
  aoa.push([]);
  aoa.push([]);
  aoa.push(makeSigRow('___________________________', '___________________________'));

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  if (colWidths.length > 0) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
  }
  return ws;
}

/**
 * Build Excel workbook for Laporan Harian (US-16).
 */
export function buildHarianWorkbook({ tanggal, harianData, tanggalCetak = new Date() }) {
  const penjualan = harianData?.ringkasan?.penjualan || {};
  const pembelian = harianData?.ringkasan?.pembelian || {};
  const transaksi = Array.isArray(harianData?.rincian_transaksi) ? harianData.rincian_transaksi : [];

  const totalBayar = transaksi.reduce((s, t) => s + Number(t.total_bayar || 0), 0);
  const totalVoucher = transaksi.reduce((s, t) => s + Number(t.dibayar_voucher || 0), 0);

  const dataRows = transaksi.map((t, idx) => [
    idx + 1,
    `#TRX-${t.id_transaksi}`,
    formatWaktuRingkas(t.waktu_transaksi),
    t.jenis_transaksi || '-',
    t.metode_pembayaran || 'Cash',
    t.nama_anggota || 'Non-Anggota',
    t.nama_kasir || '-',
    Number(t.dibayar_voucher || 0),
    Number(t.total_bayar || 0),
    Number(t.total_bayar || 0) === 0 ? 'Void' : 'Berhasil',
  ]);

  const ws = buildOfficialWorksheet({
    judulLaporan: 'LAPORAN PENJUALAN & PEMBELIAN HARIAN',
    periodeLabel: formatDateDDMMYYYY(tanggal),
    ringkasanRows: [
      ['Ringkasan Penjualan', '', 'Ringkasan Pembelian'],
      ['Total Omzet Penjualan', Number(penjualan.total_omzet || 0), 'Total Pengeluaran Pembelian', Number(pembelian.total_pengeluaran || 0)],
      ['Tunai (Cash)', Number(penjualan.total_cash || 0), 'Pembelian Tunai', Number(pembelian.total_beli_cash || 0)],
      ['Uang Seharusnya di Laci', Number(penjualan.uang_seharusnya_di_laci ?? penjualan.total_cash ?? 0), 'Pembelian Tempo / Hutang', Number(pembelian.total_beli_kredit || 0)],
      ['Pemakaian Voucher', Number(penjualan.total_voucher || 0), 'Unit Swalayan', Number(penjualan.total_swalayan || 0)],
      ['Non-Tunai / Kredit', Number(penjualan.total_kredit || 0), 'Unit Grosir', Number(penjualan.total_grosir || 0)],
    ],
    headers: ['No', 'No. Nota', 'Waktu', 'Unit', 'Metode', 'Anggota', 'Kasir', 'Voucher (Rp)', 'Total Bayar (Rp)', 'Status'],
    dataRows,
    totalRow: ['', 'TOTAL', '', '', '', '', `${transaksi.length} Transaksi`, totalVoucher, totalBayar, ''],
    colWidths: [6, 12, 18, 12, 14, 22, 18, 15, 18, 12],
    tanggalCetak,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan_Harian');
  return {
    workbook: wb,
    filename: `Laporan_Harian_${tanggal || 'Koperasi'}.xlsx`,
  };
}

/**
 * Build Excel workbook for Laporan Bulanan (Tanggal 1-31 & Margin Laba) (US-14 & US-16).
 */
export function buildBulananWorkbook({ periodeLabel, fileSlug, ringkasan, rows, tanggalCetak = new Date() }) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const dataRows = safeRows.map((item, idx) => [
    idx + 1,
    formatDateDDMMYYYY(item.tanggal),
    item.jumlah_transaksi || 0,
    item.omzet || 0,
    item.margin_laba || 0,
    `${item.persentase_margin || 0}%`,
    item.cash_in || 0,
    item.kredit_in || 0,
    item.pengeluaran || 0,
    item.cash_out || 0,
    item.kredit_out || 0,
  ]);

  const ws = buildOfficialWorksheet({
    judulLaporan: 'LAPORAN REKAPITULASI PENJUALAN & MARGIN LABA BULANAN',
    periodeLabel,
    ringkasanRows: [
      ['Total Omzet Penjualan', Number(ringkasan?.total_omzet || 0), 'Total Pengeluaran Gudang', Number(ringkasan?.total_pengeluaran || 0)],
      ['Total Margin Laba', Number(ringkasan?.total_margin_laba || 0), 'Persentase Margin Laba', `${Number(ringkasan?.persentase_margin || 0)}%`],
      ['Omzet Unit Swalayan', Number(ringkasan?.total_swalayan || 0), 'Omzet Unit Grosir', Number(ringkasan?.total_grosir || 0)],
      ['Arus Kas Bersih', Number(ringkasan?.laba_bersih_arus_kas || 0), 'Jumlah Transaksi', Number(ringkasan?.total_transaksi || 0)],
    ],
    headers: [
      'No', 'Tanggal', 'Jml Trx', 'Omzet Total (Rp)', 'Margin Laba (Rp)', '% Margin',
      'Jual Cash (Rp)', 'Jual Kredit (Rp)', 'Total Beli (Rp)', 'Beli Tunai (Rp)', 'Beli Tempo (Rp)',
    ],
    dataRows,
    totalRow: [
      '',
      'JUMLAH',
      Number(ringkasan?.total_transaksi || 0),
      Number(ringkasan?.total_omzet || 0),
      Number(ringkasan?.total_margin_laba || 0),
      `${Number(ringkasan?.persentase_margin || 0)}%`,
      Number(ringkasan?.total_cash || 0),
      Number(ringkasan?.total_kredit || 0),
      Number(ringkasan?.total_pengeluaran || 0),
      Number(ringkasan?.total_beli_cash || 0),
      Number(ringkasan?.total_beli_kredit || 0),
    ],
    colWidths: [6, 14, 10, 18, 18, 11, 16, 16, 16, 16, 16],
    tanggalCetak,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan_Bulanan');
  return {
    workbook: wb,
    filename: `Laporan_Bulanan_${fileSlug || 'Koperasi'}.xlsx`,
  };
}

/**
 * Build Excel workbook for Laporan Tahunan (12 Bulan & Margin Laba) (US-14 & US-16).
 */
export function buildTahunanWorkbook({ periodeLabel, fileSlug, ringkasan, rows, tanggalCetak = new Date() }) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const dataRows = safeRows.map((item, idx) => [
    idx + 1,
    item.bulan_nama,
    item.jumlah_transaksi || 0,
    item.swalayan || 0,
    item.grosir || 0,
    item.omzet || 0,
    item.margin_laba || 0,
    `${item.persentase_margin || 0}%`,
    item.pengeluaran || 0,
  ]);

  const ws = buildOfficialWorksheet({
    judulLaporan: 'LAPORAN REKAPITULASI PENJUALAN & MARGIN LABA TAHUNAN',
    periodeLabel,
    ringkasanRows: [
      ['Total Omzet Tahunan', Number(ringkasan?.total_omzet || 0), 'Total Pengeluaran Gudang', Number(ringkasan?.total_pengeluaran || 0)],
      ['Total Margin Laba', Number(ringkasan?.total_margin_laba || 0), 'Persentase Margin Laba', `${Number(ringkasan?.persentase_margin || 0)}%`],
      ['Arus Kas Bersih', Number(ringkasan?.laba_bersih_arus_kas || 0), 'Jumlah Transaksi', Number(ringkasan?.total_transaksi || 0)],
    ],
    headers: [
      'No', 'Bulan', 'Jml Trx', 'Swalayan (Rp)', 'Grosir (Rp)',
      'Total Omzet (Rp)', 'Margin Laba (Rp)', '% Margin', 'Pengeluaran Gudang (Rp)',
    ],
    dataRows,
    totalRow: [
      '',
      'TOTAL TAHUNAN',
      Number(ringkasan?.total_transaksi || 0),
      Number(ringkasan?.total_swalayan || 0),
      Number(ringkasan?.total_grosir || 0),
      Number(ringkasan?.total_omzet || 0),
      Number(ringkasan?.total_margin_laba || 0),
      `${Number(ringkasan?.persentase_margin || 0)}%`,
      Number(ringkasan?.total_pengeluaran || 0),
    ],
    colWidths: [6, 18, 10, 16, 16, 18, 18, 11, 22],
    tanggalCetak,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan_Tahunan');
  return {
    workbook: wb,
    filename: `Laporan_Tahunan_${fileSlug || 'Koperasi'}.xlsx`,
  };
}

/**
 * Build Excel workbook for Kalkulasi SHU Anggota with official Kop (US-16).
 */
export function buildSHUWorkbook({ tahun, params = {}, rows = [], tanggalCetak = new Date() }) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const dataRows = safeRows.map((a, idx) => [
    idx + 1,
    a.nrp,
    a.nama,
    a.pangkat,
    a.jenis_anggota,
    Number(a.simpanan || 0),
    Number(a.belanja || 0),
    Math.round(Number(a.shu_simpanan || 0)),
    Math.round(Number(a.shu_belanja || 0)),
    Math.round(Number(a.shu_bagirata || 0)),
    Math.round(Number(a.total_diterima || 0)),
    `${a.persentase_shu || 0}%`,
  ]);

  const sum = (key) => safeRows.reduce((acc, a) => acc + Number(a[key] || 0), 0);

  const ws = buildOfficialWorksheet({
    judulLaporan: 'LAPORAN PEMBAGIAN SISA HASIL USAHA (SHU) ANGGOTA',
    periodeLabel: tahun ? `Tahun Buku ${tahun}` : 'Semua Periode',
    ringkasanRows: [
      ['Total Alokasi SHU', Number(params.totalSHU || 0), 'Porsi Simpanan / Belanja / Bagi Rata', `${params.porsiSimpanan || 0}% / ${params.porsiBelanja || 0}% / ${params.porsiBagiRata || 0}%`],
      ['Jumlah Anggota Penerima', safeRows.length, 'Total SHU Dibagikan', Math.round(sum('total_diterima'))],
    ],
    headers: [
      'No', 'NRP', 'Nama Anggota', 'Pangkat', 'Jenis', 'Simpanan (Rp)', 'Belanja (Rp)',
      'Jasa Simpanan (Rp)', 'Jasa Belanja (Rp)', 'Bagi Rata (Rp)', 'Total SHU (Rp)', '% SHU',
    ],
    dataRows,
    totalRow: [
      '', 'TOTAL', `${safeRows.length} Anggota`, '', '',
      sum('simpanan'), sum('belanja'),
      Math.round(sum('shu_simpanan')), Math.round(sum('shu_belanja')),
      Math.round(sum('shu_bagirata')), Math.round(sum('total_diterima')), '100%',
    ],
    colWidths: [6, 16, 26, 14, 10, 16, 16, 16, 16, 15, 18, 10],
    tanggalCetak,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Kalkulasi_SHU');
  return {
    workbook: wb,
    filename: `Kalkulasi_SHU_Anggota_${tahun || 'Semua'}.xlsx`,
  };
}

/**
 * Build Excel workbook for Riwayat Belanja Anggota per NRP with official Kop (US-16).
 */
export function buildRiwayatBelanjaWorkbook({ tahun, rows = [], tanggalCetak = new Date() }) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const dataRows = safeRows.map((a, idx) => [
    idx + 1,
    a.nrp,
    a.nama,
    a.pangkat,
    a.jenis_anggota,
    Number(a.simpanan || 0),
    Number(a.belanja_swalayan || 0),
    Number(a.belanja_grosir || 0),
    Number(a.total_belanja || 0),
    Number(a.total_voucher_terpakai || 0),
    Number(a.jumlah_transaksi || 0),
  ]);

  const sum = (key) => safeRows.reduce((acc, a) => acc + Number(a[key] || 0), 0);

  const ws = buildOfficialWorksheet({
    judulLaporan: 'LAPORAN RIWAYAT BELANJA ANGGOTA (PER NRP)',
    periodeLabel: tahun ? `Tahun ${tahun}` : 'Semua Periode',
    headers: [
      'No', 'NRP', 'Nama Anggota', 'Pangkat', 'Jenis', 'Simpanan (Rp)',
      'Belanja Swalayan (Rp)', 'Belanja Grosir (Rp)', 'Total Belanja (Rp)',
      'Voucher Terpakai (Rp)', 'Jml Transaksi',
    ],
    dataRows,
    totalRow: [
      '', 'TOTAL', `${safeRows.length} Anggota`, '', '',
      sum('simpanan'), sum('belanja_swalayan'), sum('belanja_grosir'),
      sum('total_belanja'), sum('total_voucher_terpakai'), sum('jumlah_transaksi'),
    ],
    colWidths: [6, 16, 26, 14, 10, 16, 18, 18, 18, 18, 13],
    tanggalCetak,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Riwayat_Belanja_NRP');
  return {
    workbook: wb,
    filename: `Riwayat_Belanja_Anggota_${tahun || 'Semua'}.xlsx`,
  };
}

/**
 * Build Excel workbook for Laporan Stok Barang Koperasi with official Kop (US-16).
 */
export function buildStokBarangWorkbook({ items = [], filterLabel = 'Semua Barang', tanggalCetak = new Date() }) {
  const safeItems = Array.isArray(items) ? items : [];
  let totalGudang = 0;
  let totalSwalayan = 0;
  let totalGrosir = 0;
  let totalNilaiAset = 0;

  const dataRows = safeItems.map((b, idx) => {
    const g = Number(b.stok_gudang || 0);
    const s = Number(b.stok_swalayan || 0);
    const gr = Number(b.stok_grosir || 0);
    const totalStok = g + s + gr;
    const hargaBeli = Number(b.harga_beli || 0);
    const nilaiAset = totalStok * hargaBeli;

    totalGudang += g;
    totalSwalayan += s;
    totalGrosir += gr;
    totalNilaiAset += nilaiAset;

    return [
      idx + 1,
      b.barcode || '-',
      b.nama_barang || '-',
      b.golongan || '-',
      hargaBeli,
      Number(b.harga_swalayan || 0),
      Number(b.harga_grosir || 0),
      g,
      s,
      gr,
      totalStok,
      Number(b.stok_minimal || 0),
      nilaiAset,
    ];
  });

  const ws = buildOfficialWorksheet({
    judulLaporan: 'LAPORAN INVENTARIS & STOK BARANG KOPERASI',
    subJudul: `Filter : ${filterLabel}`,
    periodeLabel: formatTanggalIndo(tanggalCetak),
    ringkasanRows: [
      ['Total Jenis Barang (SKU)', safeItems.length, 'Total Estimasi Nilai Aset (Harga Beli)', totalNilaiAset],
      ['Total Unit Gudang / Swalayan / Grosir', `${totalGudang} / ${totalSwalayan} / ${totalGrosir}`, 'Total Keseluruhan Unit', totalGudang + totalSwalayan + totalGrosir],
    ],
    headers: [
      'No', 'Barcode', 'Nama Barang', 'Golongan', 'Harga Beli (Rp)',
      'Harga Swalayan (Rp)', 'Harga Grosir (Rp)', 'Stok Gudang',
      'Stok Swalayan', 'Stok Grosir', 'Total Stok', 'Stok Minimal', 'Nilai Aset (Rp)',
    ],
    dataRows,
    totalRow: [
      '', '', `TOTAL (${safeItems.length} Barang)`, '', '', '', '',
      totalGudang, totalSwalayan, totalGrosir,
      totalGudang + totalSwalayan + totalGrosir, '', totalNilaiAset,
    ],
    colWidths: [6, 16, 30, 14, 15, 16, 15, 12, 13, 12, 12, 12, 18],
    tanggalCetak,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan_Stok_Barang');
  const slug = `${tanggalCetak.getFullYear()}-${pad2(tanggalCetak.getMonth() + 1)}-${pad2(tanggalCetak.getDate())}`;
  return {
    workbook: wb,
    filename: `Laporan_Stok_Barang_${slug}.xlsx`,
  };
}

/**
 * Trigger browser file download for a built SheetJS workbook.
 */
export function downloadWorkbook({ workbook, filename }) {
  XLSX.writeFile(workbook, filename);
}
