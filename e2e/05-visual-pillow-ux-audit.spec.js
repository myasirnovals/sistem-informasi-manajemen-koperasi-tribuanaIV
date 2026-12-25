import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loginAsAdmin, collectPageErrors } from './helpers/test-utils.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AUDIT_OUT_DIR = path.resolve(__dirname, 'visual-audit-output');
const SHOTS_DIR = path.join(AUDIT_OUT_DIR, 'screenshots');
const MANIFEST_PATH = path.join(AUDIT_OUT_DIR, 'audit-manifest.json');
const PIL_SCRIPT = path.resolve(__dirname, 'tools', 'analyze_screenshots_pil.py');

const VIEWPORTS = [
  { key: 'desktop', width: 1366, height: 768 },
  { key: 'laptop', width: 1024, height: 768 },
  { key: 'tablet', width: 768, height: 1024 },
  { key: 'mobile', width: 375, height: 812 },
];

const APP_ROUTES = [
  { slug: 'dashboard', path: '/' },
  { slug: 'kelola-barang', path: '/kelola-barang' },
  { slug: 'kelola-anggota', path: '/kelola-anggota' },
  { slug: 'kelola-supplier', path: '/kelola-supplier' },
  { slug: 'pembelian', path: '/pembelian' },
  { slug: 'mutasi-stok', path: '/mutasi-stok' },
  { slug: 'laporan-akuntansi', path: '/laporan-akuntansi' },
  { slug: 'rekonsiliasi-kas', path: '/rekonsiliasi-kas' },
  { slug: 'kelola-pengguna', path: '/kelola-pengguna' },
  { slug: 'kasir-swalayan', path: '/kasir-swalayan' },
  { slug: 'kasir-grosir', path: '/kasir-grosir' },
];

const RAW_TECHNICAL_ERROR_PATTERNS = [
  /terjadi kesalahan pada server internal:/i,
  /terjadi kesalahan saat membuat data pembelian:/i,
  /\b(typeerror|referenceerror|syntaxerror|sqlstate|er_dup|econnrefused|stack|undefined|nan)\b/i,
  /request failed with status code/i,
  /\bcreated successfully\b/i,
];

function evaluatePopupText(source, title, message) {
  const combined = `${title || ''} | ${message || ''}`.replace(/\s+/g, ' ').trim();
  const issues = [];
  for (const rx of RAW_TECHNICAL_ERROR_PATTERNS) {
    if (rx.test(combined)) {
      issues.push({
        rule: 'UX_RAW_CALLBACK_ERROR',
        severity: 'HIGH',
        detail: `Pesan masih mengandung detail teknis/Inggris: "${combined}"`,
      });
    }
  }
  if (/^gagal$/i.test((title || '').trim()) && /^terjadi kesalahan/i.test((message || '').trim())) {
    issues.push({
      rule: 'UX_GENERIC_ERROR_NO_ACTION',
      severity: 'MEDIUM',
      detail: `Pesan error terlalu umum tanpa arahan solusi ke user: "${combined}"`,
    });
  }
  return { source, title, message: (message || '').replace(/\s+/g, ' ').trim(), issues };
}

async function inspectDomVisualMetrics(page, vpKey) {
  return page.evaluate((viewportKey) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const docOverflowX = document.documentElement.scrollWidth > vw + 1;
    const clippedItems = [];

    const candidates = document.querySelectorAll('h1, h2, h3, button, a, input, select, table, .fixed:not(aside) > div');
    for (const el of candidates) {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (el.closest('aside') && el.closest('aside').getBoundingClientRect().right <= 0) continue;

      const label = (el.innerText || el.getAttribute('placeholder') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 42);

      // Modal melebihi viewport atau menempel tepi layar mobile tanpa margin luar
      if (el.matches('.fixed:not(aside) > div')) {
        if (rect.height > vh + 2 || rect.right > vw + 2 || rect.left < -1) {
          clippedItems.push({
            rule: 'MODAL_OVERFLOW_VIEWPORT',
            severity: 'HIGH',
            detail: `Modal "${label}" keluar batas viewport (${Math.round(rect.width)}x${Math.round(rect.height)} vs ${vw}x${vh})`,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          });
        } else if (vw <= 420 && (rect.left < 6 || vw - rect.right < 6)) {
          clippedItems.push({
            rule: 'MODAL_NO_MOBILE_MARGIN',
            severity: 'MEDIUM',
            detail: `Modal "${label}" menempel tepi layar mobile (left=${Math.round(rect.left)}px, rightGap=${Math.round(vw - rect.right)}px)`,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          });
        }
      }

      // Tombol / input terpotong sisi kanan layar atau container overflow-hidden
      if (el.matches('button, input, select') && !el.closest('table')) {
        if (rect.right > vw + 2 && rect.left < vw) {
          clippedItems.push({
            rule: 'UI_CLIPPED_RIGHT_EDGE',
            severity: 'HIGH',
            detail: `Elemen ${el.tagName.toLowerCase()} "${label}" terpotong sisi kanan (${Math.round(rect.right)} > ${vw})`,
            rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          });
        }
      }

      // Teks tombol terpotong atau menyempit ekstrim pada mobile/tablet
      if (el.matches('button') && rect.width > 0 && rect.height > 54 && (el.innerText || '').trim().length > 0 && !el.closest('nav')) {
        clippedItems.push({
          rule: 'BUTTON_HEIGHT_WRAPPED_EXCESSIVE',
          severity: 'LOW',
          detail: `Tombol "${label}" tinggi ${Math.round(rect.height)}px (wrapping berlebihan)`,
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        });
      }

      // Tabel melebar melebihi parent tanpa scroll horizontal
      if (el.tagName === 'TABLE') {
        const parent = el.parentElement;
        if (parent) {
          const pStyle = window.getComputedStyle(parent);
          const pRect = parent.getBoundingClientRect();
          const hasHScroll = pStyle.overflowX === 'auto' || pStyle.overflowX === 'scroll';
          if (el.scrollWidth > pRect.width + 2 && !hasHScroll) {
            clippedItems.push({
              rule: 'TABLE_OVERFLOW_NO_SCROLL',
              severity: 'HIGH',
              detail: `Tabel "${label}" melebar (${el.scrollWidth}px > ${Math.round(pRect.width)}px) tanpa overflow-x-auto`,
              rect: { x: pRect.x, y: pRect.y, width: pRect.width, height: pRect.height },
            });
          }
        }
      }
    }

    const mainEl = document.querySelector('main');
    const mainWidth = mainEl ? mainEl.getBoundingClientRect().width : vw;

    return {
      viewportKey,
      innerWidth: vw,
      innerHeight: vh,
      docScrollWidth: document.documentElement.scrollWidth,
      docOverflowX,
      mainWidth: Math.round(mainWidth),
      clippedItems,
    };
  }, vpKey);
}

test.describe('Visual & UX Pillow Audit (Sprint 3 Discovery)', () => {
  test.setTimeout(180000);

  test('tangkap layar semua rute + device + error popup dan jalankan analisis Pillow (PIL)', async ({ page }) => {
    const pageErrors = collectPageErrors(page);
    const consoleErrors = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    fs.rmSync(AUDIT_OUT_DIR, { recursive: true, force: true });
    fs.mkdirSync(SHOTS_DIR, { recursive: true });

    const screenshots = [];
    const popupAudit = [];
    const nativeAlerts = [];

    page.on('dialog', async (dialog) => {
      const msg = dialog.message();
      nativeAlerts.push(msg);
      popupAudit.push({
        source: 'Native window.alert/confirm',
        title: dialog.type(),
        message: msg,
        issues: [{
          rule: 'UX_NATIVE_BROWSER_ALERT',
          severity: 'MEDIUM',
          detail: `Masih menggunakan native ${dialog.type()} browser ("${msg}") alih-alih modal UI aplikasi yang seragam.`,
        }],
      });
      await dialog.dismiss().catch(() => {});
    });

    async function captureShot(group, label, filename, extraFindings = []) {
      const filePath = path.join(SHOTS_DIR, filename);
      await page.waitForTimeout(180);
      const dom = await inspectDomVisualMetrics(page, group);
      const findings = [...extraFindings, ...dom.clippedItems];
      if (dom.docOverflowX) {
        findings.push({
          rule: 'HORIZONTAL_OVERFLOW',
          severity: 'HIGH',
          detail: `scrollWidth (${dom.docScrollWidth}px) > innerWidth (${dom.innerWidth}px)`,
        });
      }
      if ((group === 'mobile' || group === 'tablet') && dom.mainWidth < 300) {
        findings.push({
          rule: 'MAIN_CONTENT_TOO_NARROW',
          severity: 'CRITICAL',
          detail: `Area <main> hanya tersisa ${dom.mainWidth}px`,
        });
      }
      await page.screenshot({ path: filePath, fullPage: false });
      screenshots.push({ group, label, file: filePath, dom, findings });
    }

    // 1. Login & negative login popup
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/login');
    await page.getByPlaceholder('Masukkan nama pengguna').fill('admin_sistem');
    await page.locator('input[type="password"]').fill('salah_pass');
    await page.getByRole('button', { name: 'Masuk' }).click();
    await page.waitForTimeout(350);
    const loginErrText = await page.locator('.bg-red-50').first().innerText().catch(() => '');
    popupAudit.push(evaluatePopupText('Login Salah Password', 'Error Login', loginErrText));
    await captureShot('popups', 'login-error-mobile', 'popup_login_error_mobile.png');

    await page.setViewportSize({ width: 1366, height: 768 });
    await loginAsAdmin(page);

    // 2. Capture all 11 routes across 4 viewports
    for (const vp of VIEWPORTS) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of APP_ROUTES) {
        await page.goto(route.path);
        await page.waitForTimeout(220);
        await captureShot(vp.key, `${vp.key}-${route.slug}`, `${vp.key}_${route.slug}.png`);
      }
    }

    // 3. Probe Error Popups & Modals on Desktop & Mobile
    await page.setViewportSize({ width: 1366, height: 768 });

    // A: Kelola Barang negatif + modal mobile
    await page.goto('/kelola-barang');
    await page.getByRole('button', { name: 'Tambah Barang' }).click();
    await page.getByPlaceholder('Masukkan nama barang').fill('Probe Negatif UI');
    await page.getByPlaceholder('0').first().fill('-500');
    await page.getByRole('button', { name: 'Simpan Data' }).click();
    await page.waitForTimeout(200);
    const barangNotif = await page.locator('.fixed:not(aside)').last().innerText().catch(() => '');
    popupAudit.push(evaluatePopupText('KelolaBarang Harga Negatif', 'Peringatan', barangNotif));
    await captureShot('popups', 'popup-barang-negatif', 'popup_barang_negatif.png');
    await page.getByRole('button', { name: 'Tutup' }).click({ timeout: 2000 }).catch(() => {});

    await page.setViewportSize({ width: 375, height: 812 });
    await captureShot('popups', 'modal-tambah-barang-mobile', 'popup_modal_barang_mobile.png');
    await page.getByRole('button', { name: 'Batal' }).click({ timeout: 2000 }).catch(() => {});

    // B: Kelola Anggota Tambah Modal + Edit Modal di Mobile & Desktop
    await page.goto('/kelola-anggota');
    await page.getByRole('button', { name: 'Tambah Anggota' }).click();
    await captureShot('popups', 'modal-tambah-anggota-mobile', 'popup_modal_anggota_mobile.png');
    await page.getByRole('button', { name: 'Batal' }).click({ timeout: 2000 }).catch(() => {});

    // C: Pembelian Gudang Buat PO Modal di Mobile + negative Tambah Item
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/pembelian');
    await page.getByRole('button', { name: 'Buat PO Baru' }).click();
    await page.getByRole('button', { name: 'Tambah', exact: true }).click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(200);
    const poNotif = await page.locator('.fixed:not(aside)').last().innerText().catch(() => '');
    popupAudit.push(evaluatePopupText('PembelianGudang Tambah Item Kosong', 'Peringatan', poNotif));
    await captureShot('popups', 'popup-po-kosong', 'popup_po_kosong.png');
    await page.getByRole('button', { name: 'Tutup' }).click({ timeout: 2000 }).catch(() => {});

    await page.setViewportSize({ width: 375, height: 812 });
    await captureShot('popups', 'modal-buat-po-mobile', 'popup_modal_po_mobile.png');

    // D: Mutasi Stok modal & submit negatif/kosong
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/mutasi-stok');
    const pilihBtn = page.getByRole('button', { name: 'Pilih' }).first();
    if ((await pilihBtn.count()) > 0) {
      await pilihBtn.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(200);
      const mutasiBtn = page.getByRole('button', { name: /Proses Mutasi|Simpan Mutasi|Kirim Mutasi/i }).first();
      if ((await mutasiBtn.count()) > 0 && (await mutasiBtn.isEnabled({ timeout: 1000 }).catch(() => false))) {
        await mutasiBtn.click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(200);
        const mutasiNotif = await page.locator('.fixed:not(aside)').last().innerText({ timeout: 1000 }).catch(() => '');
        popupAudit.push(evaluatePopupText('MutasiStok Submit Kosong', 'Validasi', mutasiNotif));
        await captureShot('popups', 'popup-mutasi-kosong', 'popup_mutasi_kosong.png');
        await page.getByRole('button', { name: 'Tutup' }).click({ timeout: 1500 }).catch(() => {});
      }
    }

    // E: Kasir Swalayan empty checkout + uang kurang + Void PIN salah
    await page.goto('/kasir-swalayan');
    const bayarBtn = page.getByRole('button', { name: /Bayar & Cetak Struk/i });
    const isBayarEnabled = (await bayarBtn.count()) > 0 && (await bayarBtn.isEnabled({ timeout: 1000 }).catch(() => false));
    if (isBayarEnabled) {
      await bayarBtn.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(200);
      const kasirNotif = await page.locator('.fixed:not(aside)').last().innerText({ timeout: 1000 }).catch(() => '');
      popupAudit.push(evaluatePopupText('KasirSwalayan Keranjang Kosong', 'Notif', kasirNotif));
      await captureShot('popups', 'popup-kasir-kosong', 'popup_kasir_kosong.png');
      await page.getByRole('button', { name: 'Tutup' }).click({ timeout: 1500 }).catch(() => {});
    }

    // Tambah barang pertama lalu uji uang diterima kurang & Void PIN Salah
    const searchSwalayan = page.getByPlaceholder('Scan barcode / cari barang...');
    await searchSwalayan.fill('a');
    await page.waitForTimeout(300);
    const firstSwItem = page.locator('ul li').first();
    if ((await firstSwItem.count()) > 0) {
      await firstSwItem.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(150);
      const bayarDisabled = await bayarBtn.isDisabled().catch(() => false);
      if (!bayarDisabled) {
        await bayarBtn.click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(200);
        const uangKurangNotif = await page.locator('.fixed:not(aside)').last().innerText({ timeout: 1000 }).catch(() => '');
        popupAudit.push(evaluatePopupText('KasirSwalayan Uang Kurang', 'Notif', uangKurangNotif));
      } else {
        const paymentPanelText = await page.locator('main').innerText({ timeout: 1000 }).catch(() => '');
        const hasHint = /uang diterima kurang|masukkan nominal pembayaran/i.test(paymentPanelText);
        popupAudit.push({
          source: 'KasirSwalayan Tombol Bayar Disabled (Uang Diterima = 0)',
          title: 'Disabled Hint Check',
          message: hasHint ? 'Tersedia alasan disabled' : 'Tombol Bayar & Cetak Struk disabled tanpa pesan penjelasan mengapa nonaktif',
          issues: hasHint ? [] : [{
            rule: 'UX_DISABLED_WITHOUT_REASON',
            severity: 'MEDIUM',
            detail: 'Saat item di keranjang > 0 tetapi uang diterima = 0, tombol Bayar nonaktif tanpa keterangan "Uang diterima masih kurang".',
          }],
        });
      }
      await captureShot('popups', 'popup-kasir-uang-kurang', 'popup_kasir_uang_kurang.png');
      await page.getByRole('button', { name: 'Tutup' }).click({ timeout: 1500 }).catch(() => {});

      const voidBtn = page.getByRole('button', { name: /Void atau hapus barang/i }).first();
      if ((await voidBtn.count()) > 0) {
        await voidBtn.click({ timeout: 2000 }).catch(() => {});
        await page.locator('#void-item-modal-title').waitFor({ state: 'visible', timeout: 2500 }).catch(() => {});
        await page.getByPlaceholder(/Contoh: Salah scan|Alasan/i).fill('Uji error void', { timeout: 1500 }).catch(() => {});
        await page.locator('input[type="password"]').last().fill('000000', { timeout: 1500 }).catch(() => {});
        await page.getByRole('button', { name: /Otorisasi|Hapus Item/i }).last().click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(450);
        const voidModalText = await page.locator('[aria-labelledby="void-item-modal-title"]').innerText({ timeout: 1500 }).catch(() => '');
        popupAudit.push(evaluatePopupText('VoidItemModal PIN Salah', 'Void Error', voidModalText));
        await captureShot('popups', 'popup-void-pin-error', 'popup_void_pin_error.png');
        await page.getByRole('button', { name: 'Batal', exact: true }).click({ timeout: 1500 }).catch(() => {});
      }
    }

    // F: Laporan Akuntansi tabs pada Mobile & Desktop
    await page.goto('/laporan-akuntansi');
    await page.setViewportSize({ width: 375, height: 812 });
    await page.getByRole('button', { name: 'Bulanan' }).click();
    await captureShot('popups', 'laporan-bulanan-mobile', 'popup_laporan_bulanan_mobile.png');
    await page.getByRole('button', { name: 'Kalkulasi SHU' }).click();
    await captureShot('popups', 'laporan-shu-mobile', 'popup_laporan_shu_mobile.png');
    await page.getByRole('button', { name: 'Riwayat Belanja NRP' }).click();
    await captureShot('popups', 'laporan-nrp-mobile', 'popup_laporan_nrp_mobile.png');

    // G: Rekonsiliasi Kas kosong & Tambah Anggota kosong
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.goto('/rekonsiliasi-kas');
    const rekonBtn = page.getByRole('button', { name: /Simpan Rekonsiliasi Kas/i });
    if ((await rekonBtn.count()) > 0 && (await rekonBtn.isEnabled({ timeout: 1500 }).catch(() => false))) {
      await rekonBtn.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(200);
      const rekonNotif = await page.locator('.fixed:not(aside)').last().innerText({ timeout: 1000 }).catch(() => '');
      popupAudit.push(evaluatePopupText('RekonsiliasiKas Input Kosong', 'Validasi', rekonNotif));
      await captureShot('popups', 'popup-rekon-kosong', 'popup_rekon_kosong.png');
      await page.getByRole('button', { name: 'Tutup' }).click({ timeout: 1500 }).catch(() => {});
    }

    // H: Halaman Tambah Pengguna error submit kosong / password pendek
    await page.goto('/kelola-pengguna');
    await page.getByRole('button', { name: /Tambah Pengguna/i }).click({ timeout: 2000 }).catch(() => {});
    await page.getByRole('button', { name: /Simpan Data/i }).click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(300);
    const userErrNotif = await page.locator('.fixed:not(aside)').last().innerText({ timeout: 1000 }).catch(() => '');
    popupAudit.push(evaluatePopupText('KelolaPengguna Submit Kosong', 'Validasi', userErrNotif));
    await captureShot('popups', 'popup-pengguna-kosong', 'popup_pengguna_kosong.png');
    await page.getByRole('button', { name: 'Tutup' }).click({ timeout: 1500 }).catch(() => {});

    fs.writeFileSync(
      MANIFEST_PATH,
      JSON.stringify({ screenshots, popup_audit: popupAudit, nativeAlerts, pageErrors, consoleErrors }, null, 2),
      'utf-8'
    );

    const pilOutput = execFileSync('uv', ['run', '--with', 'pillow', 'python', PIL_SCRIPT], {
      encoding: 'utf-8',
    });
    console.log(pilOutput.trim());

    expect(pageErrors).toEqual([]);
  });
});
