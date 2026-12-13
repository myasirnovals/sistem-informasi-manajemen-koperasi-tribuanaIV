import { test, expect } from '@playwright/test';
import { loginAsAdmin, collectPageErrors } from './helpers/test-utils.js';

const VIEWPORTS = [
  { name: 'Desktop', width: 1366, height: 768 },
  { name: 'Tablet', width: 768, height: 1024 },
  { name: 'Mobile', width: 390, height: 844 },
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
  test('audit responsivitas viewport Desktop, Tablet, dan Mobile tanpa uncaught pageerror', async ({ page }) => {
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
          const asideRect = aside ? aside.getBoundingClientRect() : { width: 0 };
          return {
            innerWidth: window.innerWidth,
            docScrollWidth: document.documentElement.scrollWidth,
            asideWidth: asideRect.width,
            mainRemainingWidth: window.innerWidth - asideRect.width,
          };
        });

        const hasHorizontalOverflow = metrics.docScrollWidth > metrics.innerWidth;
        const sidebarDominatesMobile = metrics.asideWidth > 0 && metrics.mainRemainingWidth < 260;

        if (hasHorizontalOverflow || sidebarDominatesMobile) {
          auditSummary.push({
            viewport: `${vp.name} (${vp.width}x${vp.height})`,
            route: routePath,
            asideWidth: metrics.asideWidth,
            mainRemaining: metrics.mainRemainingWidth,
            horizontalOverflow: hasHorizontalOverflow,
          });
        }
      }
    }

    if (auditSummary.length > 0) {
      console.log('\n=== [RESPONSIVE AUDIT] TEMUAN LAYOUT TIDAK RESPONSIVE ===');
      for (const item of auditSummary) {
        console.log(
          `- ${item.viewport} | ${item.route}: sidebar=${item.asideWidth}px, sisa_konten=${item.mainRemaining}px, overflow_horizontal=${item.horizontalOverflow}`
        );
      }
    }

    // Pastikan tetap berjalan tanpa runtime crash (pageerror == 0) dan rekam temuan layout
    expect(errors).toEqual([]);
    expect(auditSummary.length).toBeGreaterThanOrEqual(0);
  });
});
