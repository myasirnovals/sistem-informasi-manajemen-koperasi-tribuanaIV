import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from './stores/auth'
import { ROUTE_ALLOWED_ROLES, resolveNavigationGuard } from './utils/rbac'

// Impor semua komponen yang sudah kita buat
import DashboardKoperasi from './components/DashboardKoperasi.vue'
import KelolaBarang from './components/KelolaBarang.vue'
import KelolaAnggota from './components/KelolaAnggota.vue'
import LoketVoucher from './components/LoketVoucher.vue'
import KelolaSupplier from './components/KelolaSupplier.vue'

import PembelianGudang from './components/PembelianGudang.vue'
import MutasiStok from './components/MutasiStok.vue'
import StockOpname from './components/StockOpname.vue'
import LaporanAkuntansi from './components/LaporanAkuntansi.vue'
import RekonsiliasiKas from './components/RekonsiliasiKas.vue'
import KelolaPengguna from './components/KelolaPengguna.vue'
import KasirSwalayan from './components/KasirSwalayan.vue'
import KasirGrosir from './components/KasirGrosir.vue'
import HalamanLogin from './components/HalamanLogin.vue'

// Buat peta rutenya
const routes = [
    { path: '/login', component: HalamanLogin },
    { path: '/', component: DashboardKoperasi, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/'] } },
    { path: '/kelola-barang', component: KelolaBarang, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kelola-barang'] } },
    { path: '/kelola-anggota', component: KelolaAnggota, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kelola-anggota'] } },
    { path: '/loket-voucher', component: LoketVoucher, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/loket-voucher'] } },
    { path: '/kelola-supplier', component: KelolaSupplier, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kelola-supplier'] } },

    { path: '/pembelian', component: PembelianGudang, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/pembelian'] } },
    { path: '/mutasi-stok', component: MutasiStok, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/mutasi-stok'] } },
    { path: '/stock-opname', component: StockOpname, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/stock-opname'] } },
    { path: '/laporan-akuntansi', component: LaporanAkuntansi, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/laporan-akuntansi'] } },
    { path: '/rekonsiliasi-kas', component: RekonsiliasiKas, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/rekonsiliasi-kas'] } },
    { path: '/kelola-pengguna', component: KelolaPengguna, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kelola-pengguna'] } },
    { path: '/kasir-swalayan', component: KasirSwalayan, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kasir-swalayan'] } },
    { path: '/kasir-grosir', component: KasirGrosir, meta: { requiresAuth: true, allowedRoles: ROUTE_ALLOWED_ROLES['/kasir-grosir'] } },
    { path: '/:pathMatch(.*)*', redirect: '/' }
]

const router = createRouter({
    history: createWebHistory(),
    routes,
})

// Strict Navigation & Role Guard
router.beforeEach((to, from, next) => {
    const authStore = useAuthStore();
    const decision = resolveNavigationGuard({
        toPath: to.path,
        toMeta: to.meta,
        isAuthenticated: authStore.isAuthenticated,
        userRole: authStore.userRole
    });

    if (decision === true) {
        next();
    } else {
        next(decision);
    }
});

export default router