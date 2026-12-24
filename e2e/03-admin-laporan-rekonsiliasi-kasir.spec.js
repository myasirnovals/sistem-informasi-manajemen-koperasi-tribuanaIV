import { test, expect } from '@playwright/test';
import { loginAsAdmin, getDbConnection, collectPageErrors } from './helpers/test-utils.js';

test.describe('E2E Laporan Akuntansi, SHU, Rekonsiliasi Kas, Pengguna & Kasir', () => {
  let db;

  test.beforeAll(async () => {
    db = await getDbConnection();
  });

  test.afterAll(async () => {
    if (db) await db.end();
  });

  test('Akuntansi & Laporan: Harian, Bulanan + Export, Tahunan, Kalkulasi SHU (validasi 100%), & Riwayat NRP', async ({ page }) => {
    const errors = collectPageErrors(page);
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Akuntansi & Laporan' }).click();
    await expect(page).toHaveURL(/\/laporan-akuntansi/);

    // Harian + pastikan Export to Excel tidak memicu dialog dummy & mengunduh .xlsx (US-16 / #14)
    await page.locator('input[type="date"]').first().fill('2026-07-31');
    await page.getByRole('button', { name: 'Lihat Laporan Harian' }).click();
    let dummyDialogs = 0;
    page.on('dialog', async (dialog) => {
      dummyDialogs += 1;
      await dialog.dismiss();
    });
    const dlHarianPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export to Excel' }).click();
    const dlHarian = await dlHarianPromise;
    expect(dlHarian.suggestedFilename()).toMatch(/\.xlsx$/i);
    expect(dummyDialogs).toBe(0);

    // Bulanan + filter dropdown Bulan/Tahun (#12) + KPI Margin Laba + Export Excel
    await page.getByRole('button', { name: 'Bulanan' }).click();
    await expect(page.locator('#filter-bulan-laporan')).toBeVisible();
    await expect(page.getByText(/Total Margin Laba/i).first()).toBeVisible();
    await page.getByRole('button', { name: 'Bulan Ini' }).click();
    await page.getByRole('button', { name: '30 Hari Terakhir' }).click();

    const dlPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export to Excel' }).click();
    const dl = await dlPromise;
    expect(dl.suggestedFilename()).toMatch(/\.xlsx$/i);

    // Tahunan + dropdown Tahun (#12) + Export Excel (#14)
    await page.getByRole('button', { name: 'Tahunan' }).click();
    await expect(page.locator('#filter-tahun-tahunan')).toBeVisible();
    const dlTahunanPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export to Excel' }).click();
    const dlTahunan = await dlTahunanPromise;
    expect(dlTahunan.suggestedFilename()).toMatch(/\.xlsx$/i);

    // Kalkulasi SHU: porsi != 100% menonaktifkan tombol & tampil (Harus 100%), lalu 90/5/5 = 100% aktif
    await page.getByRole('button', { name: 'Kalkulasi SHU' }).click();
    const spins = page.getByRole('spinbutton');
    const btnHitungSHU = page.getByRole('button', { name: 'Hitung Pembagian SHU' });
    await spins.nth(1).fill('70');
    await spins.nth(2).fill('5');
    await spins.nth(3).fill('5');
    await expect(page.getByText(/Harus 100%/i)).toBeVisible();
    await expect(btnHitungSHU).toBeDisabled();

    await spins.nth(1).fill('90');
    await expect(btnHitungSHU).toBeEnabled();
    await btnHitungSHU.click();

    // Riwayat Belanja NRP
    await page.getByRole('button', { name: 'Riwayat Belanja NRP' }).click();
    await page.locator('select').first().selectOption('Militer');
    await page.locator('select').first().selectOption('Semua');
    await page.locator('select').nth(1).selectOption('2026');
    await page.getByRole('button', { name: 'Muat Ulang' }).click();

    // Rekonsiliasi Kas tab embedded
    await page.getByRole('button', { name: 'Rekonsiliasi Kas' }).click();
    await expect(page.getByRole('button', { name: 'Hitung & Segarkan' })).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('Rekonsiliasi Kas: tolak uang_fisik negatif, simpan & verifikasi positif dengan cleanup', async ({ page }) => {
    const errors = collectPageErrors(page);
    const e2eNote = 'E2E-REKON-QA';
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Rekonsiliasi Kas' }).click();
    await expect(page).toHaveURL(/\/rekonsiliasi-kas/);

    try {
      await page.getByRole('button', { name: 'Hitung & Segarkan' }).click();

      // Probe nilai negatif -> wajib ditolak UI/backend
      await page.getByPlaceholder(/Contoh: 400000/i).fill('-5000000');
      await page.getByPlaceholder(/Contoh: Setoran shift pagi/i).fill(e2eNote);
      await page.getByRole('button', { name: 'Simpan Rekonsiliasi Kas' }).click();
      await page.getByRole('button', { name: 'Tutup' }).click();

      const [negRows] = await db.query('SELECT id_rekonsiliasi FROM rekonsiliasi_kas WHERE catatan = ?', [e2eNote]);
      expect(negRows.length).toBe(0);

      // Submit nominal valid -> simpan & verifikasi
      await page.getByPlaceholder(/Contoh: 400000/i).fill('5000000');
      await page.getByRole('button', { name: 'Simpan Rekonsiliasi Kas' }).click();
      await page.getByRole('button', { name: 'Tutup' }).click();

      const [created] = await db.query(
        'SELECT id_rekonsiliasi, status_verifikasi FROM rekonsiliasi_kas WHERE catatan = ? ORDER BY id_rekonsiliasi DESC LIMIT 1',
        [e2eNote]
      );
      expect(created.length).toBe(1);

      await page.getByRole('button', { name: 'Verifikasi' }).first().click();
      await page.getByRole('button', { name: 'Konfirmasi Verifikasi' }).click();
      await page.getByRole('button', { name: 'Tutup' }).click();

      const [[verified]] = await db.query('SELECT status_verifikasi FROM rekonsiliasi_kas WHERE id_rekonsiliasi = ?', [
        created[0].id_rekonsiliasi,
      ]);
      expect(verified.status_verifikasi).toBe('Terverifikasi');
    } finally {
      await db.query('DELETE FROM rekonsiliasi_kas WHERE catatan = ?', [e2eNote]);
    }

    expect(errors).toEqual([]);
  });

  test('Kelola Pengguna, Kasir Swalayan, & Kasir Grosir: buka modal & lookup NRP tidak terdaftar', async ({ page }) => {
    const errors = collectPageErrors(page);
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Kelola Pengguna' }).click();
    await expect(page).toHaveURL(/\/kelola-pengguna/);
    await page.getByRole('button', { name: 'Edit Pengguna' }).first().click();
    await page.getByRole('button', { name: 'Batal' }).click();

    await page.getByRole('link', { name: 'Kasir Swalayan' }).click();
    await expect(page).toHaveURL(/\/kasir-swalayan/);

    // Verifikasi DEF-02 (#30): pencarian barang aktif menampilkan produk di Kasir Swalayan & US-11 (#9) Void PIN modal
    const searchSwalayan = page.getByPlaceholder('Scan barcode / cari barang...');
    await searchSwalayan.fill('a');
    const firstResult = page.locator('ul li').first();
    await expect(firstResult).toBeVisible();
    await firstResult.click();

    await page.getByRole('button', { name: /Void atau hapus barang/i }).first().click();
    await expect(page.getByText('Otorisasi Void Item Keranjang')).toBeVisible();
    await page.getByRole('button', { name: 'Batal', exact: true }).click();

    await page.getByPlaceholder('Masukkan NRP / ID Anggota...').fill('4252414134314');

    await page.getByRole('link', { name: 'Kasir Grosir' }).click();
    await expect(page).toHaveURL(/\/kasir-grosir/);
    await page.getByPlaceholder('Masukkan NRP / ID Anggota...').fill('4252414134314');

    expect(errors).toEqual([]);
  });
});
