import { test, expect } from '@playwright/test';
import { loginAsAdmin, getDbConnection, collectPageErrors } from './helpers/test-utils.js';

test.describe('E2E Admin Master Data (Barang, Anggota, Supplier)', () => {
  let db;

  test.beforeAll(async () => {
    db = await getDbConnection();
  });

  test.afterAll(async () => {
    if (db) await db.end();
  });

  test('Kelola Barang: filter stok/kategori, modal Tambah/Edit/Detail, & probe angka negatif', async ({ page }) => {
    const errors = collectPageErrors(page);
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Kelola Barang' }).click();
    await expect(page).toHaveURL(/\/kelola-barang/);

    // Filter dropdowns
    await page.locator('select').first().selectOption('Stok Menipis');
    await page.locator('select').first().selectOption('Semua Stok');
    for (const kat of ['FOOD', 'NON FOOD', 'ATK', 'Semua kategori']) {
      await page.locator('select').nth(1).selectOption(kat);
    }

    // Open Tambah Barang & probe negative values
    const testBarcode = 'E2E-BAR-9901';
    try {
      await page.getByRole('button', { name: 'Tambah Barang' }).click();
      await page.getByPlaceholder('Scan atau ketik barcode').fill(testBarcode);
      await page.getByPlaceholder('Masukkan nama barang').fill('E2E Odol Test');
      await page.locator('select').nth(2).selectOption('NON FOOD');

      await page.getByPlaceholder('0').first().fill('-8');
      await page.getByPlaceholder('Contoh: 10').fill('-9');
      await page.getByPlaceholder('0').nth(2).fill('-15');
      await page.getByPlaceholder('Contoh: Bungkus, Pcs, dll').fill('Pcs');
      await page.getByPlaceholder('Contoh: 1, 5, 10').fill('-5');
      await page.getByPlaceholder('Contoh: 12, 24').fill('-9');
      await page.getByPlaceholder('Contoh: Dus, Karton, dll').fill('Kerdus');

      await page.getByRole('button', { name: 'Simpan Data' }).click();
      await page.waitForTimeout(400);

      const notifClose = page.getByRole('button', { name: 'Tutup' });
      if (await notifClose.isVisible().catch(() => false)) {
        await notifClose.click();
      }

      const [savedRows] = await db.query('SELECT id_barang, harga_beli, stok_swalayan FROM barang WHERE barcode = ?', [testBarcode]);
      expect(savedRows.length).toBe(0);

      // Close Tambah Barang modal if still open
      const cancelBtn = page.getByRole('button', { name: 'Batal' });
      if (await cancelBtn.isVisible().catch(() => false)) {
        await cancelBtn.click();
      }
    } finally {
      await db.query('DELETE FROM barang WHERE barcode = ?', [testBarcode]);
    }

    // Export Excel & Cetak PDF Stok Barang (US-16 / #14)
    const dlBarangPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export Excel' }).click();
    const dlBarang = await dlBarangPromise;
    expect(dlBarang.suggestedFilename()).toMatch(/\.xlsx$/i);

    await page.getByRole('button', { name: 'Cetak PDF' }).click();
    await expect(page.getByText(/LAPORAN INVENTARIS & STOK BARANG KOPERASI/i)).toBeVisible();
    await page.getByRole('button', { name: 'Tutup' }).click();

    // Open Detail Riwayat & Edit Barang on existing row safely
    await page.getByRole('button', { name: 'Detail Riwayat' }).first().click();
    await expect(page.getByRole('button', { name: 'Tutup' })).toBeVisible();
    await page.getByRole('button', { name: 'Tutup' }).click();

    await page.getByRole('button', { name: 'Edit Barang' }).first().click();
    await expect(page.getByText('Edit Barang').first()).toBeVisible();
    await page.getByRole('button', { name: 'Batal' }).click();

    expect(errors).toEqual([]);
  });

  test('Kelola Anggota: Ekspor Excel, Impor modal, Tambah, & probe saldo_voucher negatif', async ({ page }) => {
    const errors = collectPageErrors(page);
    const tempNrp = 'E2E-9901';
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Kelola Anggota' }).click();
    await expect(page).toHaveURL(/\/kelola-anggota/);

    // Ekspor Excel download
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Ekspor Excel' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.xlsx$/i);

    const closeNotif = page.getByRole('button', { name: 'Tutup' });
    if (await closeNotif.isVisible().catch(() => false)) {
      await closeNotif.click();
    }

    // Open/close Impor Excel modal
    await page.getByRole('button', { name: 'Impor Excel' }).click();
    await expect(page.getByText(/Impor|Excel/i).first()).toBeVisible();
    await page.getByRole('button', { name: 'Batal' }).click();

    // Tambah Anggota sementara + Edit probe saldo_voucher = -10000
    try {
      await page.getByRole('button', { name: 'Tambah Anggota' }).click();
      const modalInputs = page.locator('.fixed input[type="text"]');
      await modalInputs.nth(0).fill(tempNrp);
      await modalInputs.nth(1).fill('E2E Prajurit QA');
      await modalInputs.nth(2).fill('Letda');
      await page.getByRole('button', { name: 'Simpan' }).click();
      await page.getByRole('button', { name: 'Tutup' }).click();

      // Search & probe negative voucher edit
      await page.getByPlaceholder(/Cari nama atau NRP/i).fill(tempNrp);
      await page.getByPlaceholder(/Cari nama atau NRP/i).press('Enter');
      await expect(page.getByRole('cell', { name: tempNrp })).toBeVisible();

      await page.getByRole('button', { name: 'Edit' }).first().click();
      await page.locator('.fixed input[type="number"]').first().fill('-10000');
      await page.getByRole('button', { name: 'Simpan' }).click();
      await page.getByRole('button', { name: 'Tutup' }).click();

      const [[rowAfter]] = await db.query('SELECT saldo_voucher FROM anggota WHERE nrp = ?', [tempNrp]);
      expect(Number(rowAfter?.saldo_voucher)).toBeGreaterThanOrEqual(0);

      // Tutup modal Edit jika validasi frontend menahan submit
      const editCancel = page.getByRole('button', { name: 'Batal' });
      if (await editCancel.isVisible().catch(() => false)) {
        await editCancel.click();
      }

      // Cetak Laporan Detail modal (DEF-03 / #33: bebas ReferenceError & kop Koperasi Tribuana IV)
      await page.getByRole('button', { name: 'Cetak Laporan Detail' }).first().click();
      await expect(page.getByText('LEMBAR DATA ANGGOTA - KOPERASI TRIBUANA IV')).toBeVisible();
      await page.getByRole('button', { name: 'Tutup' }).click();
    } finally {
      await db.query('DELETE FROM anggota WHERE nrp = ?', [tempNrp]);
    }

    expect(errors).toEqual([]);
  });

  test('Kelola Supplier: Tambah, Edit probe input panjang & snippet kode, serta Hapus', async ({ page }) => {
    const errors = collectPageErrors(page);
    const tempName = 'E2E PT QA Supplier';
    let tempId = null;

    await loginAsAdmin(page);
    await page.getByRole('link', { name: 'Kelola Supplier' }).click();
    await expect(page).toHaveURL(/\/kelola-supplier/);

    try {
      await page.getByRole('button', { name: 'Tambah Supplier' }).click();
      await page.locator('.fixed input[type="text"]').nth(0).fill(tempName);
      await page.locator('.fixed input[type="text"]').nth(1).fill('08123456789');
      await page.locator('.fixed textarea').fill('Jl. QA Batujajar');
      await page.getByRole('button', { name: 'Simpan' }).click();
      await page.getByRole('button', { name: 'Tutup' }).click();

      const [rows] = await db.query('SELECT id_supplier FROM supplier WHERE nama_supplier = ? ORDER BY id_supplier DESC LIMIT 1', [tempName]);
      expect(rows.length).toBe(1);
      tempId = rows[0].id_supplier;

      // Search & probe overly long phone + JS code snippet in address
      await page.getByPlaceholder(/Cari nama supplier/i).fill(tempName);
      await page.getByPlaceholder(/Cari nama supplier/i).press('Enter');
      await expect(page.getByRole('cell', { name: tempName })).toBeVisible();

      await page.getByRole('button', { name: 'Edit' }).first().click();
      const longPhone = '0'.repeat(75);
      await page.locator('.fixed input[type="text"]').nth(1).fill(longPhone);
      await page.locator('.fixed textarea').fill('function nama(a, b) { return a; }');
      await page.getByRole('button', { name: 'Simpan' }).click();
      await page.getByRole('button', { name: 'Tutup' }).click();

      const [[updated]] = await db.query('SELECT kontak, alamat FROM supplier WHERE id_supplier = ?', [tempId]);
      expect((updated?.kontak || '').length).toBeLessThanOrEqual(25);
    } finally {
      if (tempId) {
        await db.query('DELETE FROM supplier WHERE id_supplier = ?', [tempId]);
      }
    }

    expect(errors).toEqual([]);
  });
});
