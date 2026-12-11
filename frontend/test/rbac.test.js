import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROUTE_ALLOWED_ROLES,
  canAccessPath,
  getDefaultRouteForRole,
  resolveNavigationGuard
} from '../src/utils/rbac.js';

test('BDD US-17: Kasir Swalayan hanya melihat/mengakses POS Swalayan & Rekonsiliasi Kas, ditolak ke /kelola-barang', () => {
  assert.equal(canAccessPath('Kasir Swalayan', '/kasir-swalayan'), true);
  assert.equal(canAccessPath('Kasir Swalayan', '/rekonsiliasi-kas'), true);
  assert.equal(canAccessPath('Kasir Swalayan', '/'), false);
  assert.equal(canAccessPath('Kasir Swalayan', '/kelola-barang'), false);
  assert.equal(canAccessPath('Kasir Swalayan', '/pembelian'), false);
  assert.equal(canAccessPath('Kasir Swalayan', '/laporan-akuntansi'), false);
  assert.equal(canAccessPath('Kasir Swalayan', '/kelola-pengguna'), false);
  assert.equal(canAccessPath('Kasir Swalayan', '/kasir-grosir'), false);

  const decision = resolveNavigationGuard({
    toPath: '/kelola-barang',
    toMeta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kelola-barang'] },
    isAuthenticated: true,
    userRole: 'Kasir Swalayan'
  });
  assert.deepEqual(decision, {
    path: '/kasir-swalayan',
    query: { denied: '/kelola-barang' }
  });
});

test('Kasir Grosir diarahkan ke /kasir-grosir dan dicegah mengakses rute admin/gudang', () => {
  assert.equal(getDefaultRouteForRole('Kasir Grosir'), '/kasir-grosir');
  assert.equal(canAccessPath('Kasir Grosir', '/kasir-grosir'), true);
  assert.equal(canAccessPath('Kasir Grosir', '/kasir-swalayan'), false);

  const decision = resolveNavigationGuard({
    toPath: '/kelola-pengguna',
    toMeta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kelola-pengguna'] },
    isAuthenticated: true,
    userRole: 'Kasir Grosir'
  });
  assert.deepEqual(decision, {
    path: '/kasir-grosir',
    query: { denied: '/kelola-pengguna' }
  });
});

test('Admin Gudang dapat mengakses gudang & mutasi stok tetapi ditolak ke laporan/pengguna', () => {
  assert.equal(canAccessPath('Admin Gudang', '/kelola-barang'), true);
  assert.equal(canAccessPath('Admin Gudang', '/pembelian'), true);
  assert.equal(canAccessPath('Admin Gudang', '/mutasi-stok'), true);
  assert.equal(canAccessPath('Admin Gudang', '/laporan-akuntansi'), false);
  assert.equal(canAccessPath('Admin Gudang', '/kelola-pengguna'), false);
});

test('Unauthenticated & authenticated /login redirects behave deterministically', () => {
  assert.deepEqual(
    resolveNavigationGuard({
      toPath: '/kelola-barang',
      toMeta: { requiresAuth: true },
      isAuthenticated: false,
      userRole: ''
    }),
    { path: '/login' }
  );

  assert.deepEqual(
    resolveNavigationGuard({
      toPath: '/login',
      toMeta: {},
      isAuthenticated: true,
      userRole: 'Kasir Swalayan'
    }),
    { path: '/kasir-swalayan' }
  );

  assert.equal(
    resolveNavigationGuard({
      toPath: '/laporan-akuntansi',
      toMeta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/laporan-akuntansi'] },
      isAuthenticated: true,
      userRole: 'Admin Sistem'
    }),
    true
  );
});
