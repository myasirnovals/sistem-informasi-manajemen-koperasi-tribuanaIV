import { test, expect } from '@playwright/test';
import { loginAsAdmin, getDbConnection, collectPageErrors } from './helpers/test-utils.js';

test.describe('E2E Gudang, Pembelian (PO), & Mutasi Stok', () => {
  let db;

  test.beforeAll(async () => {
    db = await getDbConnection();
  });

  test.afterAll(async () => {
    if (db) await db.end();
  });

  test('Gudang & Pembelian: navigasi 4 tab, detail PO, & probe PO negatif (Kontrabon / qty -1000 / harga -125000)', async ({ page }) => {
    const errors = collectPageErrors(page);
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Gudang & Pembelian' }).click();
    await expect(page).toHaveURL(/\/pembelian/);

    // Navigasi 4 tab & Status Stok filter
    await page.getByRole('button', { name: 'Status Stok' }).click();
    const chkMenipis = page.getByRole('checkbox', { name: /Tampilkan Hanya Stok Menipis/i });
    await chkMenipis.check();
    await chkMenipis.uncheck();

    await page.getByRole('button', { name: 'Hutang Supplier' }).click();
    await page.getByRole('button', { name: 'Riwayat PO' }).click();
    await page.getByRole('button', { name: 'Segarkan' }).click();

    // Buka detail PO yang ada
    await page.getByRole('button', { name: 'Aksi / Detail' }).first().click();
    await expect(page.getByRole('button', { name: 'Tutup' })).toBeVisible();
    await page.getByRole('button', { name: 'Tutup' }).click();

    // Probe Buat PO Baru dengan jatuh tempo masa lalu & qty/harga negatif
    const [[beforeMax]] = await db.query('SELECT COALESCE(MAX(id_pembelian), 0) AS maxId FROM pembelian');
    let createdPoId = null;

    try {
      await page.getByRole('button', { name: 'Buat PO Baru' }).click();

      // Pilih supplier pertama dari dropdown autocomplete
      const supplierInput = page.getByPlaceholder('Ketik untuk mencari supplier...');
      await supplierInput.click();
      await supplierInput.fill('PT');
      await page.waitForTimeout(300);
      const firstSupplierOption = page.locator('ul li').first();
      if (await firstSupplierOption.isVisible().catch(() => false)) {
        await firstSupplierOption.click();
      }

      // Pilih Kontrabon & tanggal jatuh tempo masa lalu
      await page.locator('select').nth(1).selectOption('Kontrabon');
      const dateInput = page.locator('input[type="date"]').first();
      if (await dateInput.isVisible().catch(() => false)) {
        await dateInput.fill('2014-03-14');
      }

      // Pilih barang pertama dari dropdown barang
      const barangInput = page.getByPlaceholder('Ketik nama atau barcode barang...');
      await barangInput.click();
      await barangInput.fill('Beras');
      await page.waitForTimeout(300);
      const firstBarangOption = page.locator('ul li').first();
      if (await firstBarangOption.isVisible().catch(() => false)) {
        await firstBarangOption.click();
      }

      // Isi jumlah negatif & harga negatif
      const spinButtons = page.getByRole('spinbutton');
      await spinButtons.first().fill('-1000');
      await spinButtons.nth(1).fill('-125000');
      await page.getByRole('button', { name: 'Tambah', exact: true }).click();
      await page.waitForTimeout(300);

      const closeErr = page.getByRole('button', { name: 'Tutup' });
      if (await closeErr.isVisible().catch(() => false)) {
        await closeErr.click();
      }

      const savePoBtn = page.getByRole('button', { name: 'Simpan Purchase Order' });
      if (await savePoBtn.isEnabled()) {
        await savePoBtn.click();
        await page.waitForTimeout(500);
        const closeBtn = page.getByRole('button', { name: 'Tutup' });
        if (await closeBtn.isVisible().catch(() => false)) {
          await closeBtn.click();
        }
      } else {
        await expect(savePoBtn).toBeDisabled();
      }

      const [newRows] = await db.query(
        'SELECT id_pembelian, status, total_biaya, jatuh_tempo FROM pembelian WHERE id_pembelian > ? ORDER BY id_pembelian DESC LIMIT 1',
        [beforeMax.maxId]
      );
      expect(newRows.length).toBe(0);
    } finally {
      if (createdPoId) {
        await db.query('DELETE FROM detail_pembelian WHERE id_pembelian = ?', [createdPoId]);
        await db.query('DELETE FROM hutang_supplier WHERE id_pembelian = ?', [createdPoId]);
        await db.query('DELETE FROM pembelian WHERE id_pembelian = ?', [createdPoId]);
      }
    }

    expect(errors).toEqual([]);
  });

  test('Mutasi Stok Gudang: filter stok, pencarian, switch tujuan Swalayan/Grosir, & riwayat mutasi', async ({ page }) => {
    const errors = collectPageErrors(page);
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Mutasi Stok Gudang' }).click();
    await expect(page).toHaveURL(/\/mutasi-stok/);

    const chkTokoKritis = page.getByRole('checkbox', { name: /Toko Kritis/i });
    const chkGudang = page.getByRole('checkbox', { name: /Stok Gudang/i });
    await chkTokoKritis.check();
    await chkTokoKritis.uncheck();
    if (await chkGudang.isChecked()) {
      await chkGudang.uncheck();
    }

    await page.getByPlaceholder(/Cari nama barang \/ barcode/i).fill('Beras');
    await page.getByRole('button', { name: 'Cari' }).click();

    // Pilih baris barang terlebih dahulu agar panel Detail Mutasi Stok (Toko Grosir/Swalayan) muncul
    await page.getByRole('button', { name: 'Pilih' }).first().click();
    await page.getByRole('button', { name: 'Toko Grosir' }).click();
    await page.getByRole('button', { name: 'Toko Swalayan' }).click();

    await page.getByRole('button', { name: 'Riwayat & Bukti Mutasi' }).click();
    await page.locator('select').first().selectOption('Grosir');
    await page.locator('select').first().selectOption('Swalayan');
    await page.locator('select').first().selectOption('');
    await page.getByRole('button', { name: 'Filter' }).click();

    await page.getByRole('button', { name: 'Form Mutasi Stok' }).click();

    expect(errors).toEqual([]);
  });

  test('Mutasi Stok Gudang [#42]: modal Bukti Mutasi tampil visible (tidak blank) saat emulateMedia print', async ({ page }) => {
    const errors = collectPageErrors(page);
    await loginAsAdmin(page);

    await page.getByRole('link', { name: 'Mutasi Stok Gudang' }).click();
    await expect(page).toHaveURL(/\/mutasi-stok/);

    await page.getByRole('button', { name: 'Riwayat & Bukti Mutasi' }).click();
    const lihatBuktiBtn = page.getByRole('button', { name: 'Lihat / Cetak' }).first();

    if (await lihatBuktiBtn.isVisible().catch(() => false)) {
      await lihatBuktiBtn.click();
    } else {
      // Fallback bila belum ada riwayat mutasi di DB: buat 1 mutasi uji minimal
      await page.getByRole('button', { name: 'Form Mutasi Stok' }).click();
      await page.getByRole('button', { name: 'Pilih' }).first().click();
      await page.getByRole('button', { name: /Proses Mutasi|Simpan Mutasi/i }).click();
    }

    const printable = page.locator('#printable-report');
    await expect(printable).toBeVisible();

    try {
      await page.emulateMedia({ media: 'print' });

      const printMetrics = await printable.evaluate((el) => {
        const table = el.querySelector('table');
        const rect = el.getBoundingClientRect();
        return {
          visibility: window.getComputedStyle(el).visibility,
          tableVisibility: table ? window.getComputedStyle(table).visibility : null,
          width: rect.width,
          height: rect.height,
          text: el.innerText,
        };
      });

      expect(printMetrics.visibility).toBe('visible');
      expect(printMetrics.tableVisibility).toBe('visible');
      expect(printMetrics.width).toBeGreaterThan(0);
      expect(printMetrics.height).toBeGreaterThan(0);
      expect(printMetrics.text).toContain('PRIMER KOPERASI KARTIKA TRIBUANA IV');
      expect(printMetrics.text).toMatch(/Bukti Mutasi Stok Gudang/i);
      expect(printMetrics.text).toContain('MUT-');

      await expect(page.getByRole('button', { name: 'Cetak Bukti' })).not.toBeVisible();
      await expect(page.getByRole('button', { name: 'Tutup', exact: true })).not.toBeVisible();
    } finally {
      await page.emulateMedia({ media: 'screen' });
    }

    await page.getByRole('button', { name: 'Tutup', exact: true }).click();
    expect(errors).toEqual([]);
  });
});
