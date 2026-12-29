#!/usr/bin/env node
/**
 * Live Vercel Deployment Smoke Test (US-20 / US-23)
 *
 * Usage:
 *   node scripts/vercel-smoke-test.mjs https://<your-app>.vercel.app [username] [password]
 *
 * Or via environment variables:
 *   VERCEL_TARGET_URL=https://<your-app>.vercel.app SMOKE_USERNAME=admin_sistem SMOKE_PASSWORD=... node scripts/vercel-smoke-test.mjs
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rawBaseUrl = process.argv[2] || process.env.VERCEL_TARGET_URL || process.env.PLAYWRIGHT_BASE_URL;
const username = process.argv[3] || process.env.SMOKE_USERNAME || '';
const password = process.argv[4] || process.env.SMOKE_PASSWORD || '';

function normalizeBaseUrl(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

function extractSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') {
    return headers.getSetCookie();
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

export async function runSmokeSuite({ baseUrl, username: user = '', password: pass = '', fetchImpl = fetch } = {}) {
  const target = normalizeBaseUrl(baseUrl);
  if (!target || !/^https?:\/\//i.test(target)) {
    throw new Error('URL target wajib diawali http:// atau https:// (contoh: https://koperasi.vercel.app)');
  }

  const isHttps = target.startsWith('https://');
  const results = [];

  async function check(id, title, fn) {
    const startedAt = Date.now();
    try {
      const detail = await fn();
      results.push({ id, title, passed: true, durationMs: Date.now() - startedAt, detail: detail || 'OK' });
    } catch (error) {
      results.push({ id, title, passed: false, durationMs: Date.now() - startedAt, detail: error.message });
    }
  }

  // 1. Healthcheck & Cloud DB connectivity
  await check('VRC-01', 'GET /api/health (API & Cloud DB connected)', async () => {
    const res = await fetchImpl(`${target}/api/health`);
    const body = await res.json().catch(() => null);
    if (res.status !== 200) {
      throw new Error(`Expected HTTP 200, got ${res.status} (${JSON.stringify(body)})`);
    }
    if (!body || body.status !== 'ok' || body.database !== 'connected') {
      throw new Error(`Unexpected health payload: ${JSON.stringify(body)}`);
    }
    return `HTTP 200, db=${body.database}, env=${body.environment}`;
  });

  // 2. Defensive Security Headers
  await check('VRC-02', 'Defensive HTTP Security Headers & no x-powered-by', async () => {
    const res = await fetchImpl(`${target}/api/health`);
    const nosniff = res.headers.get('x-content-type-options');
    const frame = res.headers.get('x-frame-options');
    const csp = res.headers.get('content-security-policy');
    const poweredBy = res.headers.get('x-powered-by');
    if (nosniff !== 'nosniff') throw new Error(`Missing/invalid x-content-type-options: ${nosniff}`);
    if (frame !== 'DENY') throw new Error(`Missing/invalid x-frame-options: ${frame}`);
    if (!csp) throw new Error('Missing content-security-policy header');
    if (poweredBy) throw new Error(`x-powered-by should be hidden, got: ${poweredBy}`);
    return 'nosniff, DENY, CSP present; x-powered-by hidden';
  });

  // 3. SPA Deep-link rewrites (no 404 on hard refresh)
  await check('VRC-03', 'SPA deep-link rewrites (/login, /kasir-swalayan, /loket-voucher, /stock-opname)', async () => {
    const spaPaths = ['/login', '/kasir-swalayan', '/loket-voucher', '/stock-opname'];
    for (const spaPath of spaPaths) {
      const res = await fetchImpl(`${target}${spaPath}`, { redirect: 'follow' });
      const contentType = res.headers.get('content-type') || '';
      const text = await res.text();
      if (res.status !== 200) {
        throw new Error(`${spaPath} returned HTTP ${res.status} (expected 200 index.html)`);
      }
      if (!contentType.includes('text/html') || !text.toLowerCase().includes('<html')) {
        throw new Error(`${spaPath} did not return HTML SPA shell (content-type=${contentType})`);
      }
    }
    return `All ${spaPaths.length} SPA routes returned HTTP 200 HTML`;
  });

  // 4. Strict CORS rejects untrusted origin
  await check('VRC-04', 'Strict CORS menolak origin arbitrer (https://evil-untrusted.example)', async () => {
    const res = await fetchImpl(`${target}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://evil-untrusted.example',
        'Access-Control-Request-Method': 'POST',
      },
    });
    const acao = res.headers.get('access-control-allow-origin');
    if (acao && acao.toLowerCase().includes('evil-untrusted.example')) {
      throw new Error(`CORS mistakenly allowed untrusted origin: ${acao}`);
    }
    if (acao === '*') {
      throw new Error('CORS returned wildcard * with credentials');
    }
    return `Blocked cleanly (ACAO=${acao || 'none'})`;
  });

  // 5. Protected endpoints reject anonymous access (401)
  await check('VRC-05', 'Endpoint terproteksi menolak akses tanpa token (401)', async () => {
    const protectedPaths = ['/api/barang', '/api/users', '/api/laporan/harian'];
    for (const apiPath of protectedPaths) {
      const res = await fetchImpl(`${target}${apiPath}`);
      if (res.status !== 401) {
        throw new Error(`${apiPath} returned HTTP ${res.status} without token (expected 401)`);
      }
    }
    return `All ${protectedPaths.length} protected routes enforced HTTP 401`;
  });

  // 6. Optional authenticated E2E cookie check (login -> protected GET -> logout)
  if (user && pass) {
    let tokenCookiePair = '';

    await check('VRC-06', `POST /api/auth/login & validasi cookie JWT (${user})`, async () => {
      const res = await fetchImpl(`${target}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: user, password: pass }),
      });
      const body = await res.json().catch(() => null);
      if (res.status !== 200) {
        throw new Error(`Login gagal HTTP ${res.status}: ${JSON.stringify(body)}`);
      }
      const cookies = extractSetCookies(res.headers);
      const tokenHeader = cookies.find((c) => /^token=/i.test(c.trim()));
      if (!tokenHeader) {
        throw new Error('Set-Cookie header untuk token JWT tidak ditemukan');
      }
      const lower = tokenHeader.toLowerCase();
      if (!lower.includes('httponly')) throw new Error(`Cookie token tidak memiliki HttpOnly: ${tokenHeader}`);
      if (isHttps && !lower.includes('secure')) {
        throw new Error(`Cookie token pada HTTPS tidak memiliki flag Secure: ${tokenHeader}`);
      }
      tokenCookiePair = tokenHeader.split(';')[0];
      return `Login OK (${body?.user?.nama_role || 'user'}), cookie HttpOnly${isHttps ? '+Secure' : ''} valid`;
    });

    await check('VRC-07', 'Akses API terproteksi memakai Cookie JWT & Logout membersihkan sesi', async () => {
      if (!tokenCookiePair) throw new Error('Dilewati karena login gagal');

      for (const authedPath of ['/api/dashboard', '/api/barang']) {
        const res = await fetchImpl(`${target}${authedPath}`, {
          headers: { Cookie: tokenCookiePair },
        });
        if (res.status !== 200) {
          throw new Error(`${authedPath} dengan cookie valid mengembalikan HTTP ${res.status}`);
        }
      }

      const logoutRes = await fetchImpl(`${target}/api/auth/logout`, {
        method: 'POST',
        headers: { Cookie: tokenCookiePair },
      });
      if (logoutRes.status !== 200) {
        throw new Error(`Logout mengembalikan HTTP ${logoutRes.status}`);
      }
      return 'GET /api/dashboard, /api/barang (200) & POST /api/auth/logout (200) berhasil';
    });
  }

  const passedCount = results.filter((r) => r.passed).length;
  return {
    target,
    allPassed: passedCount === results.length,
    passedCount,
    totalCount: results.length,
    results,
  };
}

// CLI execution guard (safe when imported by unit tests on Windows)
const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  if (!rawBaseUrl) {
    console.error('Usage: node scripts/vercel-smoke-test.mjs https://<your-app>.vercel.app [username] [password]');
    process.exit(1);
  }

  runSmokeSuite({ baseUrl: rawBaseUrl, username, password })
    .then((summary) => {
      console.log(`\n=== Vercel Deployment Smoke Test: ${summary.target} ===`);
      for (const r of summary.results) {
        const badge = r.passed ? 'PASS' : 'FAIL';
        console.log(`[${badge}] ${r.id} - ${r.title} (${r.durationMs}ms)\n       ${r.detail}`);
      }
      console.log(`\nResult: ${summary.passedCount}/${summary.totalCount} checks passed.\n`);
      process.exit(summary.allPassed ? 0 : 1);
    })
    .catch((err) => {
      console.error('Smoke test aborted:', err.message);
      process.exit(1);
    });
}
