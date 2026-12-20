import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as XLSX from 'xlsx';

import {
  isSupervisorEligibleRole,
  validateVoidItemInput,
  buildVoidItemPayload,
} from '../src/utils/voidCart.js';

import {
  KOP_RESMI,
  normalizeBulananReport,
  normalizeTahunanReport,
  buildHarianWorkbook,
  buildBulananWorkbook,
  buildTahunanWorkbook,
  buildSHUWorkbook,
  buildRiwayatBelanjaWorkbook,
  buildStokBarangWorkbook,
} from '../src/utils/laporanExport.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMPONENTS_DIR = path.resolve(__dirname, '../src/components');

const readComponent = (name) => fs.readFileSync(path.join(COMPONENTS_DIR, name), 'utf8');

// ==================================================
// US-11 (#9): Otorisasi Void Item Keranjang Kasir
// ==================================================
test('US-11 voidCart: validasi input alasan & PIN supervisor positif dan negatif', () => {
  assert.equal(validateVoidItemInput({ alasan: '', supervisorPin: '123456' }).valid, false);
  assert.equal(validateVoidItemInput({ alasan: 'Salah scan', supervisorPin: '' }).valid, false);
  assert.equal(validateVoidItemInput({ alasan: 'Salah scan', supervisorPin: '123' }).valid, false);
  assert.equal(validateVoidItemInput({ alasan: 'Salah scan', supervisorPin: '12 34' }).valid, false);
  assert.equal(validateVoidItemInput({ alasan: 'Salah scan barcode', supervisorPin: '123456' }).valid, true);
});

test('US-11 voidCart: buildVoidItemPayload & isSupervisorEligibleRole', () => {
  const payload = buildVoidItemPayload(
    { id_barang: 42, nama: 'Beras 5kg', qty: 2, harga: 65000, subtotal: 130000 },
    { alasan: '  Salah scan barcode  ', supervisorPin: ' 123456 ', username: ' admin_sistem ' }
  );
  assert.deepEqual(payload, {
    id_barang: 42,
    id_transaksi: null,
    alasan: 'Salah scan barcode',
    supervisor_pin: '123456',
    nominal_batal: 130000,
    username: 'admin_sistem',
  });

  const payloadWithoutUsername = buildVoidItemPayload(
    { id_barang: 7, qty: 3, harga: 10000 },
    { alasan: 'Batal beli', supervisorPin: '9999' }
  );
  assert.equal('username' in payloadWithoutUsername, false);
  assert.equal(payloadWithoutUsername.nominal_batal, 30000);

  assert.equal(isSupervisorEligibleRole('Admin Sistem'), true);
  assert.equal(isSupervisorEligibleRole('  supervisor '), true);
  assert.equal(isSupervisorEligibleRole('Kasir Swalayan'), false);
  assert.equal(isSupervisorEligibleRole('Kasir Grosir'), false);
});

test('US-11 Kasir UI: KasirSwalayan & KasirGrosir mewajibkan modal PIN supervisor saat hapus item', () => {
  for (const fileName of ['KasirSwalayan.vue', 'KasirGrosir.vue']) {
    const src = readComponent(fileName);
    assert.match(src, /import VoidItemModal from '\.\/VoidItemModal\.vue'/, `${fileName} must import VoidItemModal`);
    assert.match(src, /<VoidItemModal\b/, `${fileName} must render VoidItemModal`);
    assert.match(src, /isVoidModalOpen\.value = true/, `${fileName} must open void modal on delete`);
    assert.match(src, /onVoidItemAuthorized/, `${fileName} must remove item only after authorization`);
  }
  const modalSrc = readComponent('VoidItemModal.vue');
  assert.match(modalSrc, /\/transaksi\/void-item/, 'VoidItemModal must call POST /transaksi/void-item');
});

// ==================================================
// US-14 (#12): Laporan Bulanan (1-31) & Tahunan + Margin Laba
// ==================================================
test('US-14 normalizeBulananReport: mempertahankan tren harian 1-31 dan ringkasan margin laba', () => {
  const tren = Array.from({ length: 31 }, (_, i) => ({
    tanggal: `2026-08-${String(i + 1).padStart(2, '0')}`,
    hari: i + 1,
    total_omzet: i === 0 ? 500000 : 0,
    total_keuntungan: i === 0 ? 100000 : 0,
    margin_laba: i === 0 ? 100000 : 0,
    persentase_margin: i === 0 ? 20 : 0,
    total_cash: i === 0 ? 400000 : 0,
    total_kredit: i === 0 ? 100000 : 0,
    total_swalayan: i === 0 ? 300000 : 0,
    total_grosir: i === 0 ? 200000 : 0,
    total_pengeluaran: i === 0 ? 150000 : 0,
    total_beli_cash: i === 0 ? 150000 : 0,
    total_beli_kredit: 0,
    jumlah_transaksi: i === 0 ? 5 : 0,
  }));

  const normalized = normalizeBulananReport({
    periode: { bulan: 8, tahun: 2026, nama_bulan: 'Agustus', startDate: '2026-08-01', endDate: '2026-08-31' },
    ringkasan: {
      total_omzet: 500000,
      total_margin_laba: 100000,
      persentase_margin: 20,
      total_pengeluaran: 150000,
      laba_bersih_arus_kas: 350000,
      total_transaksi: 5,
    },
    tren_harian: tren,
  });

  assert.equal(normalized.rows.length, 31);
  assert.equal(normalized.rows[0].hari, 1);
  assert.equal(normalized.rows[30].hari, 31);
  assert.equal(normalized.ringkasan.total_margin_laba, 100000);
  assert.equal(normalized.ringkasan.persentase_margin, 20);
  assert.equal(normalized.ringkasan.laba_bersih_arus_kas, 350000);
});

test('US-14 normalizeTahunanReport: memetakan 12 bulan & ringkasan margin laba tahunan', () => {
  const trenBulanan = Array.from({ length: 12 }, (_, idx) => ({
    bulan: `2026-${String(idx + 1).padStart(2, '0')}`,
    bulan_angka: idx + 1,
    total_omzet: idx === 7 ? 1200000 : 0,
    margin_laba: idx === 7 ? 240000 : 0,
    persentase_margin: idx === 7 ? 20 : 0,
    total_swalayan: idx === 7 ? 700000 : 0,
    total_grosir: idx === 7 ? 500000 : 0,
    total_pengeluaran: idx === 7 ? 400000 : 0,
    jumlah_transaksi: idx === 7 ? 12 : 0,
  }));

  const normalized = normalizeTahunanReport({
    periode: { tahun: 2026, startDate: '2026-01-01', endDate: '2026-12-31' },
    tren_bulanan: trenBulanan,
  });

  assert.equal(normalized.rows.length, 12);
  assert.equal(normalized.rows[7].bulan_nama, 'Agustus 2026');
  assert.equal(normalized.ringkasan.total_omzet, 1200000);
  assert.equal(normalized.ringkasan.total_margin_laba, 240000);
  assert.equal(normalized.ringkasan.persentase_margin, 20);
});

test('US-14 UI: LaporanAkuntansi menyediakan dropdown Bulan/Tahun dan card Total Margin Laba', () => {
  const src = readComponent('LaporanAkuntansi.vue');
  assert.match(src, /id="filter-bulan-laporan"/);
  assert.match(src, /id="filter-tahun-bulanan"/);
  assert.match(src, /id="filter-tahun-tahunan"/);
  assert.match(src, /\/laporan\/bulanan\?bulan=/);
  assert.match(src, /\/laporan\/tahunan\?tahun=/);
  assert.match(src, /Total Margin Laba/);
});

// ==================================================
// US-16 (#14): Ekspor Seluruh Laporan ke Excel (.xlsx) & PDF Resmi
// ==================================================
test('US-16 Excel Workbooks: semua jenis laporan menghasilkan file .xlsx valid dengan Kop resmi & blok TTD', () => {
  const tanggalCetak = new Date(2026, 11, 20);

  const builtWorkbooks = [
    buildHarianWorkbook({
      tanggal: '2026-08-15',
      harianData: {
        ringkasan: {
          penjualan: { total_omzet: 150000, total_cash: 150000, total_voucher: 0, total_kredit: 0, total_swalayan: 150000, total_grosir: 0 },
          pembelian: { total_pengeluaran: 50000, total_beli_cash: 50000, total_beli_kredit: 0 },
        },
        rincian_transaksi: [
          { id_transaksi: 101, waktu_transaksi: '2026-08-15T09:00:00Z', jenis_transaksi: 'Swalayan', metode_pembayaran: 'Cash', nama_anggota: 'Budi', nama_kasir: 'Kasir 1', dibayar_voucher: 0, total_bayar: 150000 },
        ],
      },
      tanggalCetak,
    }),
    buildBulananWorkbook({
      periodeLabel: 'Agustus 2026',
      fileSlug: 'Agustus_2026',
      ringkasan: { total_omzet: 500000, total_margin_laba: 100000, persentase_margin: 20, total_pengeluaran: 150000, laba_bersih_arus_kas: 350000, total_transaksi: 5 },
      rows: [{ tanggal: '2026-08-01', jumlah_transaksi: 5, omzet: 500000, margin_laba: 100000, persentase_margin: 20, cash_in: 500000, kredit_in: 0, pengeluaran: 150000, cash_out: 150000, kredit_out: 0 }],
      tanggalCetak,
    }),
    buildTahunanWorkbook({
      periodeLabel: 'Tahun 2026',
      fileSlug: '2026',
      ringkasan: { total_omzet: 1200000, total_margin_laba: 240000, persentase_margin: 20, total_swalayan: 700000, total_grosir: 500000, total_pengeluaran: 400000, laba_bersih_arus_kas: 800000, total_transaksi: 12 },
      rows: [{ bulan_nama: 'Agustus 2026', jumlah_transaksi: 12, swalayan: 700000, grosir: 500000, omzet: 1200000, margin_laba: 240000, persentase_margin: 20, pengeluaran: 400000 }],
      tanggalCetak,
    }),
    buildSHUWorkbook({
      tahun: '2026',
      params: { totalSHU: 10000000, porsiSimpanan: 50, porsiBelanja: 25, porsiBagiRata: 25 },
      rows: [{ nrp: '001', nama: 'Budi', pangkat: 'Serda', jenis_anggota: 'Militer', simpanan: 1000000, belanja: 500000, shu_simpanan: 500000, shu_belanja: 250000, shu_bagirata: 250000, total_diterima: 1000000, persentase_shu: 10 }],
      tanggalCetak,
    }),
    buildRiwayatBelanjaWorkbook({
      tahun: '2026',
      rows: [{ nrp: '001', nama: 'Budi', pangkat: 'Serda', jenis_anggota: 'Militer', simpanan: 1000000, belanja_swalayan: 300000, belanja_grosir: 200000, total_belanja: 500000, total_voucher_terpakai: 100000, jumlah_transaksi: 3 }],
      tanggalCetak,
    }),
    buildStokBarangWorkbook({
      items: [{ barcode: '899001', nama_barang: 'Beras 5kg', golongan: 'FOOD', harga_beli: 60000, harga_swalayan: 65000, harga_grosir: 63000, stok_gudang: 20, stok_swalayan: 10, stok_grosir: 5, stok_minimal: 10 }],
      filterLabel: 'Semua Barang Aktif',
      tanggalCetak,
    }),
  ];

  for (const { workbook, filename } of builtWorkbooks) {
    assert.match(filename, /\.xlsx$/);
    const sheetName = workbook.SheetNames[0];
    const ws = workbook.Sheets[sheetName];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
    const flatText = aoa.flat().map((v) => String(v ?? '')).join(' | ');

    assert.ok(flatText.includes(KOP_RESMI.instansi), `${filename} must contain official Kop header`);
    assert.ok(flatText.includes('Mengetahui,'), `${filename} must contain signature block`);
    assert.ok(flatText.includes(KOP_RESMI.urusanUsahaLabel), `${filename} must contain Urusan Usaha signature`);

    const buf = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
    assert.ok(Buffer.isBuffer(buf) && buf.length > 500, `${filename} must serialize to valid xlsx buffer`);
  }
});

test('US-16 UI: tidak ada alert dummy Export Excel dan tersedia Print PDF di LaporanAkuntansi & KelolaBarang', () => {
  const laporanSrc = readComponent('LaporanAkuntansi.vue');
  assert.doesNotMatch(laporanSrc, /sedang dalam tahap pengembangan/i, 'Dummy alert must be removed');
  assert.match(laporanSrc, /<LaporanPrintModal\b/);
  assert.match(laporanSrc, /bukaCetakPDF\('Harian'\)/);
  assert.match(laporanSrc, /bukaCetakPDF\('Bulanan'\)/);
  assert.match(laporanSrc, /bukaCetakPDF\('Tahunan'\)/);
  assert.match(laporanSrc, /bukaCetakPDF\('SHU'\)/);
  assert.match(laporanSrc, /bukaCetakPDF\('RiwayatBelanja'\)/);

  const barangSrc = readComponent('KelolaBarang.vue');
  assert.match(barangSrc, /<LaporanPrintModal\b/);
  assert.match(barangSrc, /exportStokExcel/);
  assert.match(barangSrc, /bukaCetakStokPDF/);
});
