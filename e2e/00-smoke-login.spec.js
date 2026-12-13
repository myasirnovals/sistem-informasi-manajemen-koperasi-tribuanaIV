import { test, expect } from '@playwright/test';
import { loginAsAdmin, collectPageErrors } from './helpers/test-utils.js';

test.describe('E2E Auth & Smoke Navigation', () => {
  test('mengalihkan user belum login ke /login dan menolak kredensial salah', async ({ page }) => {
    const errors = collectPageErrors(page);

    await page.goto('/kelola-barang');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.locator('input[type="password"]')).toBeVisible();

    // Negative login #1: password salah
    await page.getByPlaceholder('Masukkan nama pengguna').fill('admin_sistem');
    await page.locator('input[type="password"]').fill('admin123');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText(/salah|gagal|ditolak/i).first()).toBeVisible();

    // Negative login #2: username tidak terdaftar
    await page.getByPlaceholder('Masukkan nama pengguna').fill('admin');
    await page.locator('input[type="password"]').fill('admin123');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await expect(page).toHaveURL(/\/login/);

    expect(errors).toEqual([]);
  });

  test('login valid admin_sistem memuat KPI Dashboard dan logout mengembalikan ke /login', async ({ page }) => {
    const errors = collectPageErrors(page);

    await loginAsAdmin(page);
    await expect(page.getByText('Omzet per Sektor')).toBeVisible();
    await expect(page.getByText('Stok Kritis')).toBeVisible();

    await page.getByRole('button', { name: 'Keluar' }).click();
    await expect(page).toHaveURL(/\/login/);

    expect(errors).toEqual([]);
  });
});
