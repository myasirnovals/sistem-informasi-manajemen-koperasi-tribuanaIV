/**
 * Single source of truth for frontend Role-Based Access Control (RBAC).
 * Pure module so it can be shared across router guards, sidebar menus, and unit tests.
 */

export const ROUTE_ALLOWED_ROLES = {
  '/': [
    'Admin Sistem',
    'Admin Pembelian',
    'Admin Order',
    'Admin Gudang',
    'Admin Penjualan',
    'Supervisor',
    'Pimpinan'
  ],
  '/kelola-barang': ['Admin Sistem', 'Admin Penjualan', 'Admin Gudang'],
  '/kelola-anggota': ['Admin Sistem'],
  '/loket-voucher': ['Admin Sistem', 'Admin Penjualan', 'Supervisor', 'Kasir Swalayan'],
  '/kelola-supplier': ['Admin Sistem', 'Admin Pembelian'],
  '/pembelian': ['Admin Sistem', 'Admin Pembelian', 'Admin Order', 'Admin Gudang', 'Admin Penjualan'],
  '/mutasi-stok': ['Admin Sistem', 'Admin Gudang', 'Admin Penjualan'],
  '/stock-opname': ['Admin Sistem', 'Admin Gudang', 'Admin Penjualan'],
  '/laporan-akuntansi': ['Admin Sistem', 'Admin Penjualan', 'Supervisor', 'Pimpinan'],
  '/rekonsiliasi-kas': ['Admin Sistem', 'Admin Penjualan', 'Supervisor', 'Pimpinan', 'Kasir Swalayan', 'Kasir Grosir'],
  '/kelola-pengguna': ['Admin Sistem'],
  '/kasir-swalayan': ['Admin Sistem', 'Kasir Swalayan'],
  '/kasir-grosir': ['Admin Sistem', 'Kasir Grosir']
};

export const ROLE_DEFAULT_ROUTES = {
  'admin sistem': '/',
  'admin pembelian': '/',
  'admin order': '/pembelian',
  'admin gudang': '/',
  'admin penjualan': '/',
  'supervisor': '/laporan-akuntansi',
  'pimpinan': '/laporan-akuntansi',
  'kasir swalayan': '/kasir-swalayan',
  'kasir grosir': '/kasir-grosir'
};

export function normalizeRole(roleName) {
  return String(roleName || '').trim().toLowerCase();
}

export function hasRoleAccess(roleName, allowedRoles) {
  if (!Array.isArray(allowedRoles) || allowedRoles.length === 0) {
    return true;
  }
  const normalized = normalizeRole(roleName);
  if (!normalized) return false;
  return allowedRoles.some((role) => normalizeRole(role) === normalized);
}

export function canAccessPath(roleName, path) {
  const allowedRoles = ROUTE_ALLOWED_ROLES[path];
  if (!allowedRoles) return true;
  return hasRoleAccess(roleName, allowedRoles);
}

export function getDefaultRouteForRole(roleName) {
  const normalized = normalizeRole(roleName);
  if (ROLE_DEFAULT_ROUTES[normalized]) {
    return ROLE_DEFAULT_ROUTES[normalized];
  }
  if (normalized.includes('kasir') && normalized.includes('grosir')) {
    return '/kasir-grosir';
  }
  if (normalized.includes('kasir')) {
    return '/kasir-swalayan';
  }
  return '/';
}

/**
 * Evaluate navigation guard decision for Vue Router `beforeEach`.
 * Returns `true` when navigation is allowed, or a redirect location object.
 */
export function resolveNavigationGuard({ toPath, toMeta = {}, isAuthenticated, userRole }) {
  if (toMeta.requiresAuth && !isAuthenticated) {
    return { path: '/login' };
  }

  if (toPath === '/login' && isAuthenticated) {
    return { path: getDefaultRouteForRole(userRole) };
  }

  if (toMeta.requiresAuth && isAuthenticated) {
    const allowedRoles = toMeta.allowedRoles || ROUTE_ALLOWED_ROLES[toPath];
    if (allowedRoles && !hasRoleAccess(userRole, allowedRoles)) {
      const fallbackPath = getDefaultRouteForRole(userRole);
      if (fallbackPath === toPath) {
        return { path: '/login' };
      }
      return {
        path: fallbackPath,
        query: { denied: toPath }
      };
    }
  }

  return true;
}
