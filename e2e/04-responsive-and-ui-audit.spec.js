import { test, expect } from '@playwright/test';
import { loginAsAdmin, collectPageErrors } from './helpers/test-utils.js';

const VIEWPORTS = [
  { name: 'Desktop', width: 1366, height: 768, expectMobileDrawer: false },
  { name: 'Laptop', width: 1024, height: 768, expectMobileDrawer: false },
  { name: 'Tablet', width: 768, height: 1024, expectMobileDrawer: true },
  { name: 'Mobile', width: 375, height: 812, expectMobileDrawer: true },
];

const ADMIN_ROUTES = [
  '/',
  '/kelola-barang',
  '/kelola-anggota',
  '/pembelian',
  '/mutasi-stok',
  '/laporan-akuntansi',
  '/kasir-swalayan',
];

test.describe('E2E Responsive & UI Console Audit', () => {
  test('audit responsivitas viewport Desktop, Laptop, Tablet, dan Mobile tanpa overflow & pageerror (#31)', async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.setViewportSize({ width: 1366, height: 768 });
    await loginAsAdmin(page);

    const auditSummary = [];

    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      for (const routePath of ADMIN_ROUTES) {
        await page.goto(routePath);
        await page.waitForTimeout(250);

        const metrics = await page.evaluate(() => {
          const aside = document.querySelector('aside');
          const asideRect = aside ? aside.getBoundingClientRect() : { left: 0, right: 0, width: 0 };
          const visibleAsideWidth = asideRect.right > 0 && asideRect.left >= 0 ? asideRect.width : 0;
          return {
            innerWidth: window.innerWidth,
            docScrollWidth: document.documentElement.scrollWidth,
            visibleAsideWidth,
            mainRemainingWidth: window.innerWidth - visibleAsideWidth,
          };
        });

        const hasHorizontalOverflow = metrics.docScrollWidth > metrics.innerWidth + 1;
        const sidebarSqueezesViewport = vp.expectMobileDrawer && metrics.visibleAsideWidth > 0;

        if (hasHorizontalOverflow || sidebarSqueezesViewport) {
          auditSummary.push({
            viewport: `${vp.name} (${vp.width}x${vp.height})`,
            route: routePath,
            visibleAsideWidth: metrics.visibleAsideWidth,
            docScrollWidth: metrics.docScrollWidth,
            innerWidth: metrics.innerWidth,
            horizontalOverflow: hasHorizontalOverflow,
          });
        }
      }
    }

    // Verifikasi drawer mobile bekerja di 375x812 (DEF-01)
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    const toggleBtn = page.getByTestId('sidebar-toggle');
    await expect(toggleBtn).toBeVisible();
    await toggleBtn.click();
    await page.waitForTimeout(250);
    const asideAfterOpen = await page.evaluate(() => document.querySelector('aside')?.getBoundingClientRect().left ?? -999);
    expect(asideAfterOpen).toBeGreaterThanOrEqual(0);
    await page.getByRole('button', { name: 'Tutup menu navigasi' }).click();

    // Verifikasi DEF-04: tombol aksi di Kelola Barang tidak terpotong pada 1024x768
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto('/kelola-barang');
    const editBtn = page.getByRole('button', { name: 'Edit Barang' }).first();
    await editBtn.scrollIntoViewIfNeeded();
    await expect(editBtn).toBeVisible();

    expect(errors).toEqual([]);
    expect(auditSummary).toEqual([]);
  });
});
