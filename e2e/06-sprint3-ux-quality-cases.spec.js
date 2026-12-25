import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginAsAdmin } from './helpers/test-utils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

/**
 * SPRINT 3 TEST CASES — HASIL ANALISIS VISUAL PILLOW (PIL) & AUDIT UX ERROR
 *
 * Setiap test di bawah ini berasal dari pelanggaran aturan UI/UX/Error yang terdeteksi
 * pada screenshot Pillow (05-visual-pillow-ux-audit.spec.js) dan audit controller.
 * Ditandai dengan test.fail() selama perbaikan Sprint 3 belum dikerjakan oleh tim dev.
 * Ketika tim dev sudah memperbaikinya, Playwright akan memberi tahu agar .fail() dilepas
 * menjadi regression guard permanen.
 */
test.describe('Sprint 3 Test Cases (Visual Responsive, Modal Mobile, & Error UX)', () => {
  test('TC-S3-01: Tabel & tombol header KelolaSupplier, KelolaAnggota, KelolaPengguna, Pembelian, MutasiStok harus responsif tanpa terpotong di Mobile (375x812)', async ({ page }) => {
    test.fail(true, 'Sprint 3 Dev Ticket: overflow-x-auto & header flex-wrap belum diterapkan merata di semua halaman pada 375x812.');
    await loginAsAdmin(page);
    await page.setViewportSize({ width: 375, height: 812 });

    const routesToCheck = ['/kelola-supplier', '/kelola-anggota', '/kelola-pengguna', '/pembelian', '/mutasi-stok'];
    const violations = [];

    for (const r of routesToCheck) {
      await page.goto(r);
      await page.waitForTimeout(250);
      const res = await page.evaluate((routePath) => {
        const vw = window.innerWidth;
        const found = [];

        for (const btn of document.querySelectorAll('header button, main > header button, .flex button')) {
          const st = window.getComputedStyle(btn);
          if (st.display === 'none' || st.visibility === 'hidden' || btn.closest('aside')) continue;
          const rect = btn.getBoundingClientRect();
          if (rect.width === 0) continue;
          if (rect.right > vw + 2) {
            found.push(`${routePath}: tombol "${btn.innerText.trim()}" terpotong kanan (${Math.round(rect.right)} > ${vw})`);
          }
          if (rect.height > 54 && !btn.closest('nav')) {
            found.push(`${routePath}: tombol "${btn.innerText.trim()}" wrapping berlebihan (${Math.round(rect.height)}px)`);
          }
        }

        for (const tbl of document.querySelectorAll('table')) {
          const parent = tbl.parentElement;
          if (!parent) continue;
          const pStyle = window.getComputedStyle(parent);
          const pRect = parent.getBoundingClientRect();
          const hasHScroll = pStyle.overflowX === 'auto' || pStyle.overflowX === 'scroll';
          if (tbl.scrollWidth > pRect.width + 2 && !hasHScroll) {
            found.push(`${routePath}: tabel overflow (${tbl.scrollWidth}px > ${Math.round(pRect.width)}px) tanpa overflow-x-auto`);
          }
        }
        return found;
      }, r);
      violations.push(...res);
    }

    expect(violations).toEqual([]);
  });

  test('TC-S3-02: Modal form utama pada Mobile (375x812) tetap berada di dalam viewport dengan jarak tepi memadai (Regression Guard)', async ({ page }) => {
    await loginAsAdmin(page);
    await page.setViewportSize({ width: 375, height: 812 });

    const checks = [
      { route: '/kelola-barang', trigger: 'Tambah Barang' },
      { route: '/kelola-anggota', trigger: 'Tambah Anggota' },
    ];
    const modalIssues = [];

    for (const item of checks) {
      await page.goto(item.route);
      await page.getByRole('button', { name: item.trigger }).click();
      await page.waitForTimeout(200);
      const box = await page.locator('.fixed:not(aside) > div').first().boundingBox();
      if (!box || box.x < 8 || 375 - (box.x + box.width) < 8 || box.height > 812) {
        modalIssues.push(`${item.route} (${item.trigger}): box=${JSON.stringify(box)}`);
      }
      await page.getByRole('button', { name: 'Batal' }).click().catch(() => {});
    }

    expect(modalIssues).toEqual([]);
  });

  test('TC-S3-03: Backend controller tidak boleh mengembalikan error.message mentah (callback DB/JS) ke respon HTTP 500 user', async () => {
    test.fail(true, 'Sprint 3 Dev Ticket: barang.controller, pembelian.controller, supplier.controller, dan transaksi.controller masih mengirim raw error.message ke user.');
    const ctrlDir = path.join(REPO_ROOT, 'backend', 'src', 'controllers');
    const files = fs.readdirSync(ctrlDir).filter((f) => f.endsWith('.js'));
    const leaks = [];

    for (const file of files) {
      const content = fs.readFileSync(path.join(ctrlDir, file), 'utf-8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/res\.status\(500\)\.json\([^)]*(error|err)\.message/.test(line)) {
          leaks.push(`${file}:${idx + 1} -> ${line.trim()}`);
        }
      });
    }

    expect(leaks).toEqual([]);
  });

  test('TC-S3-04: Frontend tidak boleh memakai native browser alert() untuk pesan error/sukses (gunakan modal notif seragam)', async () => {
    test.fail(true, 'Sprint 3 Dev Ticket: LaporanAkuntansi.vue masih memakai window.alert() pada aksi void transaksi.');
    const compDir = path.join(REPO_ROOT, 'frontend', 'src', 'components');
    const files = fs.readdirSync(compDir).filter((f) => f.endsWith('.vue'));
    const alerts = [];

    for (const file of files) {
      const content = fs.readFileSync(path.join(compDir, file), 'utf-8');
      const lines = content.split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (/\balert\s*\(/.test(line)) {
          alerts.push(`${file}:${idx + 1} -> ${line.trim()}`);
        }
      });
    }

    expect(alerts).toEqual([]);
  });

  test('TC-S3-05: Kasir Swalayan menampilkan alasan jelas saat tombol Bayar nonaktif & tabel kosong memakai colspan penuh (6 kolom)', async ({ page }) => {
    test.fail(true, 'Sprint 3 Dev Ticket: KasirSwalayan belum memberi hint saat uang kurang (tombol disabled) dan empty row masih colspan=5.');
    await loginAsAdmin(page);
    await page.goto('/kasir-swalayan');

    const emptyColspan = await page.locator('tbody td').first().getAttribute('colspan');
    expect(Number(emptyColspan)).toBe(6);

    await page.getByPlaceholder('Scan barcode / cari barang...').fill('a');
    await page.locator('ul li').first().click();
    await expect(page.getByText(/Uang diterima masih kurang/i)).toBeVisible();
  });
});
