import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ROUTE_ALLOWED_ROLES,
  normalizeRole,
  hasRoleAccess,
  canAccessPath,
  getDefaultRouteForRole,
  resolveNavigationGuard,
} from '../src/utils/rbac.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '../src');

test('RBAC positive & negative access matrix across all cooperative roles', () => {
  const allPaths = Object.keys(ROUTE_ALLOWED_ROLES);

  // Admin Sistem can access all 11 protected paths
  for (const p of allPaths) {
    assert.equal(canAccessPath('Admin Sistem', p), true, `Admin Sistem should access ${p}`);
  }

  // Admin Pembelian
  assert.equal(canAccessPath('Admin Pembelian', '/kelola-supplier'), true);
  assert.equal(canAccessPath('Admin Pembelian', '/pembelian'), true);
  assert.equal(canAccessPath('Admin Pembelian', '/kelola-pengguna'), false);
  assert.equal(canAccessPath('Admin Pembelian', '/kasir-swalayan'), false);

  // Admin Order
  assert.equal(getDefaultRouteForRole('Admin Order'), '/pembelian');
  assert.equal(canAccessPath('Admin Order', '/pembelian'), true);
  assert.equal(canAccessPath('Admin Order', '/kelola-anggota'), false);
  assert.equal(canAccessPath('Admin Order', '/laporan-akuntansi'), false);

  // Admin Penjualan
  assert.equal(canAccessPath('Admin Penjualan', '/mutasi-stok'), true);
  assert.equal(canAccessPath('Admin Penjualan', '/laporan-akuntansi'), true);
  assert.equal(canAccessPath('Admin Penjualan', '/kelola-pengguna'), false);

  // Supervisor & Pimpinan
  for (const role of ['Supervisor', 'Pimpinan']) {
    assert.equal(getDefaultRouteForRole(role), '/laporan-akuntansi');
    assert.equal(canAccessPath(role, '/laporan-akuntansi'), true);
    assert.equal(canAccessPath(role, '/rekonsiliasi-kas'), true);
    assert.equal(canAccessPath(role, '/kelola-pengguna'), false);
    assert.equal(canAccessPath(role, '/kasir-grosir'), false);
  }
});

test('RBAC handles case/whitespace padding and rejects SQLi/XSS/empty roles safely', () => {
  assert.equal(normalizeRole('  Kasir Swalayan  '), 'kasir swalayan');
  assert.equal(canAccessPath('  kasir swalayan ', '/kasir-swalayan'), true);
  assert.equal(canAccessPath('  kasir swalayan ', '/kelola-pengguna'), false);

  const hostileRoles = [
    '',
    null,
    undefined,
    "Admin Sistem' OR '1'='1",
    '<script>alert(1)</script>',
    '__proto__',
    'constructor',
  ];

  for (const role of hostileRoles) {
    for (const protectedPath of Object.keys(ROUTE_ALLOWED_ROLES)) {
      assert.equal(
        hasRoleAccess(role, ROUTE_ALLOWED_ROLES[protectedPath]),
        false,
        `Hostile/empty role ${String(role)} must be denied on ${protectedPath}`
      );
    }
  }
});

test('resolveNavigationGuard prevents redirect loops when fallback equals target path', () => {
  const decision = resolveNavigationGuard({
    toPath: '/kasir-swalayan',
    toMeta: { requiresAuth: true, allowedRoles: ['Admin Sistem'] },
    isAuthenticated: true,
    userRole: 'Kasir Swalayan',
  });
  assert.deepEqual(decision, { path: '/login' });
});

test('Frontend DOM XSS static safety scan: zero dangerous v-html or innerHTML in Vue/JS src', () => {
  const files = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.vue') || entry.name.endsWith('.js')) files.push(full);
    }
  }
  walk(SRC_DIR);
  assert.ok(files.length > 0);

  const dangerousHits = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    if (/\bv-html\b/.test(content)) dangerousHits.push(`${path.basename(file)}: v-html`);
    if (/\.innerHTML\s*=/.test(content)) dangerousHits.push(`${path.basename(file)}: innerHTML`);
    if (/document\.write\s*\(/.test(content)) dangerousHits.push(`${path.basename(file)}: document.write`);
    if (/\beval\s*\(/.test(content)) dangerousHits.push(`${path.basename(file)}: eval`);
  }

  assert.deepEqual(dangerousHits, [], `Found dangerous DOM sinks: ${dangerousHits.join(', ')}`);
});
