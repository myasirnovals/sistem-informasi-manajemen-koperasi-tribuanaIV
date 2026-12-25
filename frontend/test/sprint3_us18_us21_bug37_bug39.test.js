import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { canAccessPath } from '../src/utils/rbac.js';
import {
  getClaimableMonths,
  calculateSelectedVoucherTotal,
  buildKlaimVoucherPayload,
} from '../src/utils/loketVoucher.js';
import {
  getStockForLocation,
  getItemLowStockStatus,
  validateStockOpnameInput,
  validateBarangRusakInput,
} from '../src/utils/stockOpname.js';
import {
  validateSupplierForm,
  validateAnggotaForm,
  validatePenggunaForm,
} from '../src/utils/factualValidation.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const COMPONENTS_DIR = path.resolve(__dirname, '../src/components');
const readComponent = (name) => fs.readFileSync(path.join(COMPONENTS_DIR, name), 'utf8');

// ==================================================
// #24 (US-18): Loket Voucher Bulanan & Kebijakan Kasir
// ==================================================
test('US-18 loketVoucher: helper klaim multi-bulan, kalkulasi total & validasi payload', () => {
  const claimable = getClaimableMonths([
    { bulan: 1, status: 'Sudah Diambil' },
    { bulan: 2, status: 'Tersimpan' },
    { bulan: 5, status: 'Tersimpan' },
    { bulan: 3, status: 'Tersimpan' },
  ]);
  assert.deepEqual(claimable, [2, 3, 5]);
  assert.equal(calculateSelectedVoucherTotal([2, 3, 5, 5], 100000), 300000);

  assert.equal(buildKlaimVoucherPayload({ nrp: '', tahun: 2026, bulanList: [1] }).valid, false);
  assert.equal(buildKlaimVoucherPayload({ nrp: '001', tahun: 1990, bulanList: [1] }).valid, false);
  assert.equal(buildKlaimVoucherPayload({ nrp: '001', tahun: 2026, bulanList: [] }).valid, false);
  assert.equal(buildKlaimVoucherPayload({ nrp: '001', tahun: 2026, bulanList: [13] }).valid, false);

  const ok = buildKlaimVoucherPayload({
    nrp: ' 2109001 ',
    tahun: 2026,
    bulanList: [4, 2, 3, 2],
    keterangan: '  Diambil pasca tugas dinas ',
  });
  assert.equal(ok.valid, true);
  assert.deepEqual(ok.payload, {
    nrp: '2109001',
    tahun: 2026,
    bulan_list: [2, 3, 4],
    keterangan: 'Diambil pasca tugas dinas',
  });
});

test('US-18 RBAC & UI: /loket-voucher dan pembatasan voucher hanya di Kasir Swalayan', () => {
  assert.equal(canAccessPath('Admin Sistem', '/loket-voucher'), true);
  assert.equal(canAccessPath('Admin Penjualan', '/loket-voucher'), true);
  assert.equal(canAccessPath('Supervisor', '/loket-voucher'), true);
  assert.equal(canAccessPath('Kasir Swalayan', '/loket-voucher'), true);
  assert.equal(canAccessPath('Kasir Grosir', '/loket-voucher'), false);
  assert.equal(canAccessPath('Admin Gudang', '/loket-voucher'), false);

  const loketSrc = readComponent('LoketVoucher.vue');
  assert.match(loketSrc, /\/voucher\/loket\?/);
  assert.match(loketSrc, /\/voucher\/loket\/klaim/);

  const grosirSrc = readComponent('KasirGrosir.vue');
  assert.match(grosirSrc, /nominal_voucher:\s*0/);
  assert.match(grosirSrc, /tidak berlaku di Kasir Grosir/i);

  const swalayanSrc = readComponent('KasirSwalayan.vue');
  assert.match(swalayanSrc, /seluruh barang unit Swalayan/i);
});

// ==================================================
// #27 (US-21): Stock Opname, Barang Rusak & Peringatan Dini
// ==================================================
test('US-21 stockOpname: perhitungan status stok minimum & validasi opname/rusak', () => {
  const sampleItem = { stok_gudang: 20, stok_swalayan: 5, stok_grosir: 0, stok_minimal: 10 };
  assert.equal(getStockForLocation(sampleItem, 'Gudang'), 20);
  assert.equal(getStockForLocation(sampleItem, 'Swalayan'), 5);
  assert.equal(getStockForLocation(sampleItem, 'Grosir'), 0);

  const lowStatus = getItemLowStockStatus(sampleItem);
  assert.equal(lowStatus.isLow, true);
  assert.equal(lowStatus.status, 'Habis');
  assert.deepEqual(lowStatus.lokasiMenipis, ['Swalayan', 'Grosir']);

  const okStatus = getItemLowStockStatus({ stok_gudang: 20, stok_swalayan: 15, stok_grosir: 12, stok_minimal: 10 });
  assert.equal(okStatus.isLow, false);
  assert.equal(okStatus.status, 'Aman');

  assert.equal(validateStockOpnameInput({ id_barang: 1, lokasi: 'Gudang', stok_fisik: -1, alasan: 'cek' }).valid, false);
  assert.equal(validateStockOpnameInput({ id_barang: 1, lokasi: 'Gudang', stok_fisik: 10, alasan: '' }).valid, false);
  assert.equal(validateStockOpnameInput({ id_barang: 1, lokasi: 'Invalid', stok_fisik: 10, alasan: 'cek' }).valid, false);
  const opnameOk = validateStockOpnameInput({ id_barang: 5, lokasi: 'Swalayan', stok_fisik: 12, alasan: 'Opname rutin' });
  assert.equal(opnameOk.valid, true);
  assert.equal(opnameOk.payload.stok_fisik, 12);

  assert.equal(validateBarangRusakInput({ id_barang: 1, lokasi: 'Gudang', jumlah: 0, alasan: 'rusak' }).valid, false);
  assert.equal(validateBarangRusakInput({ id_barang: 1, lokasi: 'Gudang', jumlah: 10, currentStock: 5, alasan: 'rusak' }).valid, false);
  assert.equal(validateBarangRusakInput({ id_barang: 1, lokasi: 'Gudang', jumlah: 2, jenis: 'Hilang', alasan: 'rusak' }).valid, false);
  const rusakOk = validateBarangRusakInput({
    id_barang: 5,
    lokasi: 'Gudang',
    jumlah: 2,
    jenis: 'Kedaluwarsa',
    tanggal_kedaluwarsa: '2026-12-01',
    alasan: 'Melewati tanggal exp',
    currentStock: 10,
  });
  assert.equal(rusakOk.valid, true);
  assert.equal(rusakOk.payload.tanggal_kedaluwarsa, '2026-12-01');
});

test('US-21 RBAC & UI: /stock-opname dan indikator stok minimum di Dashboard & KelolaBarang', () => {
  assert.equal(canAccessPath('Admin Sistem', '/stock-opname'), true);
  assert.equal(canAccessPath('Admin Gudang', '/stock-opname'), true);
  assert.equal(canAccessPath('Admin Penjualan', '/stock-opname'), true);
  assert.equal(canAccessPath('Kasir Swalayan', '/stock-opname'), false);
  assert.equal(canAccessPath('Kasir Grosir', '/stock-opname'), false);

  const opnameSrc = readComponent('StockOpname.vue');
  assert.match(opnameSrc, /\/barang\/opname/);
  assert.match(opnameSrc, /\/barang\/rusak/);
  assert.match(opnameSrc, /\/barang\/peringatan-stok/);

  const dashSrc = readComponent('DashboardKoperasi.vue');
  assert.match(dashSrc, /getItemLowStockStatus/);
  assert.match(dashSrc, /\/stock-opname/);

  const barangSrc = readComponent('KelolaBarang.vue');
  assert.match(barangSrc, /\/barang\/peringatan-stok/);
  assert.match(barangSrc, /getItemLowStockStatus/);
});

// ==================================================
// #39: Validasi Input Faktual Frontend
// ==================================================
test('Issue #39 factualValidation: telepon domestik supplier 10-13 digit awalan 0, NRP anggota, & username/password pengguna', () => {
  // Supplier phone
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: '0812345678' }).valid, true);
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: '0215551234' }).valid, true);
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: '0812345678901' }).valid, true);
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: '0812-3456-7890' }).valid, true);
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: '0812345' }).valid, false);
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: '08123456789012' }).valid, false);
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: '628123456789' }).valid, false);
  assert.equal(validateSupplierForm({ nama_supplier: 'PT Maju', kontak: 'abc08123456' }).valid, false);

  // Anggota
  assert.equal(validateAnggotaForm({ nrp: '2109001', nama: 'Budi', pangkat: 'Serda', jenis_anggota: 'Militer', saldo_voucher: 100000 }).valid, true);
  assert.equal(validateAnggotaForm({ nrp: '12', nama: 'Budi', pangkat: 'Serda', jenis_anggota: 'Militer' }).valid, false);
  assert.equal(validateAnggotaForm({ nrp: '2109001', nama: 'Budi', pangkat: 'Serda', jenis_anggota: 'Sipil' }).valid, false);
  assert.equal(validateAnggotaForm({ nrp: '2109001', nama: 'Budi', pangkat: 'Serda', jenis_anggota: 'PNS', saldo_voucher: -1 }).valid, false);

  // Pengguna
  assert.equal(validatePenggunaForm({ nama_pengguna: 'Andi', username: 'andi_kasir', id_role: 2, password: 'secret1' }, { isEdit: false }).valid, true);
  assert.equal(validatePenggunaForm({ nama_pengguna: 'Andi', username: 'andi kasir', id_role: 2, password: 'secret1' }, { isEdit: false }).valid, false);
  assert.equal(validatePenggunaForm({ nama_pengguna: 'Andi', username: 'andi_kasir', id_role: 2, password: '123' }, { isEdit: false }).valid, false);
  assert.equal(validatePenggunaForm({ nama_pengguna: 'Andi', username: 'andi_kasir', id_role: 2, password: '' }, { isEdit: true }).valid, true);
  assert.equal(validatePenggunaForm({ nama_pengguna: 'Andi', username: 'andi_kasir', id_role: 2, password: '123' }, { isEdit: true }).valid, false);
});

test('Issue #39 UI constraints: KelolaSupplier, KelolaAnggota, KelolaPengguna menerapkan validasi faktual', () => {
  const supSrc = readComponent('KelolaSupplier.vue');
  assert.match(supSrc, /minlength="10"/);
  assert.match(supSrc, /maxlength="13"/);
  assert.match(supSrc, /validateSupplierForm/);

  const angSrc = readComponent('KelolaAnggota.vue');
  assert.match(angSrc, /minlength="3"/);
  assert.match(angSrc, /validateAnggotaForm/);

  const usrSrc = readComponent('KelolaPengguna.vue');
  assert.match(usrSrc, /minlength="6"/);
  assert.match(usrSrc, /validatePenggunaForm/);
});

// ==================================================
// #37 (TC-S3-01, TC-S3-04, TC-S3-05): Responsive, Zero alert(), UX Kasir
// ==================================================
test('Issue #37 (TC-S3-04): zero native window.alert() across all Vue components', () => {
  const files = fs.readdirSync(COMPONENTS_DIR).filter((f) => f.endsWith('.vue'));
  const alerts = [];
  for (const file of files) {
    const content = readComponent(file);
    if (/\balert\s*\(/.test(content)) {
      alerts.push(file);
    }
  }
  assert.deepEqual(alerts, [], `Found native alert() in: ${alerts.join(', ')}`);
});

test('Issue #37 (TC-S3-01 & TC-S3-05): overflow-x-auto di semua tabel master/gudang & hint Kasir + colspan=6', () => {
  for (const file of ['KelolaSupplier.vue', 'KelolaAnggota.vue', 'KelolaPengguna.vue']) {
    const src = readComponent(file);
    assert.ok(src.includes('overflow-x-auto bg-white'), `${file} table wrapper must use overflow-x-auto`);
  }

  const poSrc = readComponent('PembelianGudang.vue');
  assert.ok(poSrc.includes('border border-slate-200 rounded-lg overflow-x-auto'), 'Buat PO Baru table must use overflow-x-auto');

  const swalayanSrc = readComponent('KasirSwalayan.vue');
  assert.match(swalayanSrc, /<td colspan="6"/);
  assert.match(swalayanSrc, /Uang diterima masih kurang/i);
});
