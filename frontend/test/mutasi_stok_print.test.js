import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mutasiPath = path.resolve(__dirname, '../src/components/MutasiStok.vue');
const stylePath = path.resolve(__dirname, '../src/style.css');

test('Issue #42: style.css menampilkan #printable-report pada @media print', () => {
  const styleCss = fs.readFileSync(stylePath, 'utf8');
  assert.match(styleCss, /@media print\s*\{/);
  assert.match(styleCss, /#printable-report,\s*#printable-report \*\s*\{\s*visibility:\s*visible\s*!important;/);
});

test('Issue #42: MutasiStok.vue memakai #printable-report lengkap dengan kop resmi & tombol aksi di luar area cetak', () => {
  const src = fs.readFileSync(mutasiPath, 'utf8');
  assert.match(src, /import\s*\{\s*KOP_RESMI\s*\}\s*from\s*'\.\.\/utils\/laporanExport'/);
  assert.ok(src.includes('id="printable-report"'), 'Modal Bukti Mutasi wajib memiliki id="printable-report"');

  const printStart = src.indexOf('id="printable-report"');
  const footerStart = src.indexOf('print:hidden', printStart);
  assert.ok(printStart > -1 && footerStart > printStart, 'Footer print:hidden harus muncul setelah #printable-report');

  const printableBlock = src.slice(printStart, footerStart);
  const requiredFields = [
    'KOP_RESMI.instansi',
    'KOP_RESMI.subInstansi',
    'KOP_RESMI.alamat',
    'buktiMutasiAktif.kode_mutasi',
    'formatDateTime(buktiMutasiAktif.created_at)',
    'buktiMutasiAktif.nama_petugas',
    'buktiMutasiAktif.nama_barang',
    'buktiMutasiAktif.tujuan',
    'buktiMutasiAktif.stok_gudang_sebelum',
    'buktiMutasiAktif.stok_gudang_sesudah',
    'buktiMutasiAktif.stok_tujuan_sebelum',
    'buktiMutasiAktif.stok_tujuan_sesudah',
    'buktiMutasiAktif.catatan',
  ];

  for (const field of requiredFields) {
    assert.ok(printableBlock.includes(field), `Area #printable-report harus memuat ${field}`);
  }

  // Pastikan tombol aksi modal tidak ikut masuk ke dalam #printable-report
  assert.equal(printableBlock.includes('Cetak Bukti'), false, 'Tombol Cetak Bukti harus berada di luar #printable-report');
  assert.equal(printableBlock.includes('isBuktiModalOpen = false'), false, 'Tombol tutup modal harus berada di luar #printable-report');
  assert.match(src, /aria-label="Tutup modal bukti mutasi"/);
  assert.ok(src.includes('print:static print:block print:bg-white print:p-0'));
});
