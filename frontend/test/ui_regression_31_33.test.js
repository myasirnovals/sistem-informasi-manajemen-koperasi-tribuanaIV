import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const componentsDir = path.resolve(__dirname, '../src/components');

function readComponent(name) {
  return fs.readFileSync(path.join(componentsDir, name), 'utf8');
}

test('Issue #33: tidak ada @blur="setTimeout(...)" inline dan tidak ada kop PROGRAM ANTIGRAVITY', () => {
  const files = fs.readdirSync(componentsDir).filter((f) => f.endsWith('.vue'));
  for (const file of files) {
    const src = readComponent(file);
    assert.equal(/@blur\s*=\s*["'][^"']*setTimeout/.test(src), false, `${file} masih memanggil setTimeout langsung di @blur`);
    assert.equal(src.includes('PROGRAM ANTIGRAVITY'), false, `${file} masih memuat teks PROGRAM ANTIGRAVITY`);
  }

  const anggotaSrc = readComponent('KelolaAnggota.vue');
  assert.match(anggotaSrc, /const isLoadingPrint = ref\(false\)/);
  assert.match(anggotaSrc, /const printData = ref\(null\)/);
  assert.ok(anggotaSrc.includes('LEMBAR DATA ANGGOTA - KOPERASI TRIBUANA IV'));

  const loginSrc = readComponent('HalamanLogin.vue');
  assert.ok(loginSrc.includes('for="login-username"'));
  assert.ok(loginSrc.includes('id="login-username"'));
  assert.ok(loginSrc.includes('autocomplete="username"'));
  assert.ok(loginSrc.includes('for="login-password"'));
  assert.ok(loginSrc.includes('id="login-password"'));
  assert.ok(loginSrc.includes('autocomplete="current-password"'));
});

test('Issue #31: AdminLayout mobile drawer, KelolaBarang overflow-x-auto, dan grid responsif Dashboard/Kasir/Laporan', () => {
  const layoutSrc = readComponent('AdminLayout.vue');
  assert.ok(layoutSrc.includes('data-testid="sidebar-toggle"'));
  assert.ok(layoutSrc.includes('lg:static lg:translate-x-0'));
  assert.ok(layoutSrc.includes('isSidebarOpen'));

  const barangSrc = readComponent('KelolaBarang.vue');
  assert.ok(barangSrc.includes('overflow-x-auto bg-white'));
  assert.equal(barangSrc.includes('rounded-lg shadow-sm overflow-hidden bg-white'), false);

  const dashSrc = readComponent('DashboardKoperasi.vue');
  assert.ok(dashSrc.includes('grid-cols-1 sm:grid-cols-2 xl:grid-cols-4'));
  assert.ok(dashSrc.includes('grid-cols-1 lg:grid-cols-3'));

  for (const kasirFile of ['KasirSwalayan.vue', 'KasirGrosir.vue']) {
    const src = readComponent(kasirFile);
    assert.ok(src.includes('flex-col lg:flex-row'), `${kasirFile} harus menumpuk vertikal di layar kecil`);
    assert.ok(src.includes('w-full lg:w-[360px] xl:w-[380px]'), `${kasirFile} panel kanan harus w-full di mobile/tablet`);
  }

  const laporanSrc = readComponent('LaporanAkuntansi.vue');
  assert.ok(laporanSrc.includes('grid-cols-1 md:grid-cols-2'));
  assert.ok(laporanSrc.includes('flex-col xl:flex-row'));
});
