<script setup>
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuthStore } from '../stores/auth';
import { canAccessPath } from '../utils/rbac';

// useRoute digunakan untuk mendeteksi URL mana yang sedang aktif saat ini
const route = useRoute();
const router = useRouter();
const authStore = useAuthStore();
const user = computed(() => authStore.user);
const userRole = computed(() => authStore.userRole);

const deniedPathNotice = ref('');
const isSidebarOpen = ref(false);

watch(
  () => route.path,
  () => {
    isSidebarOpen.value = false;
  }
);

watch(
  () => route.query.denied,
  (deniedPath) => {
    if (deniedPath) {
      deniedPathNotice.value = `Akses ke halaman "${deniedPath}" ditolak untuk peran ${userRole.value || 'Anda'}.`;
      const cleanQuery = { ...route.query };
      delete cleanQuery.denied;
      router.replace({ path: route.path, query: cleanQuery });
    }
  },
  { immediate: true }
);

const canSee = (path) => canAccessPath(userRole.value, path);

const prosesLogout = async () => {
  await authStore.logout();
  router.push('/login');
};
</script>

<template>
  <div class="flex h-screen w-full bg-slate-50 font-sans text-slate-800 overflow-hidden">

    <!-- Backdrop Mobile/Tablet Drawer -->
    <div
      v-if="isSidebarOpen"
      @click="isSidebarOpen = false"
      class="fixed inset-0 bg-slate-900/50 z-30 lg:hidden"
      aria-hidden="true"
    ></div>
    
    <aside
      class="fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col justify-between flex-shrink-0 transform transition-transform duration-200 ease-in-out lg:static lg:translate-x-0"
      :class="isSidebarOpen ? 'translate-x-0 shadow-xl' : '-translate-x-full'"
    >
      <div class="flex-1 flex flex-col min-h-0">
        <!-- Logo Koperasi -->
        <div class="p-5 flex items-center justify-between gap-3 border-b border-slate-200 flex-shrink-0">
          <div class="flex items-center gap-3 min-w-0">
            <div class="bg-blue-600 text-white p-2 rounded-md flex-shrink-0">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
              </svg>
            </div>
            <div class="min-w-0">
              <h2 class="text-sm font-bold leading-tight text-slate-800 truncate">Koperasi Tribuana IV</h2>
              <p class="text-xs text-slate-500 m-0">Swalayan & Grosir</p>
            </div>
          </div>
          <button
            type="button"
            @click="isSidebarOpen = false"
            aria-label="Tutup menu navigasi"
            class="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-700 hover:bg-slate-100"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <!-- Daftar Menu Dinamis Menggunakan router-link -->
        <nav class="p-3 flex flex-col gap-1 overflow-y-auto flex-1">
          
          <router-link v-if="canSee('/')" to="/" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" /></svg>
            Dashboard
          </router-link>
          
          <router-link v-if="canSee('/kelola-barang')" to="/kelola-barang" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/kelola-barang' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>
            Kelola Barang
          </router-link>

          <router-link v-if="canSee('/kelola-anggota')" to="/kelola-anggota" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/kelola-anggota' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
            Kelola Anggota
          </router-link>

          <router-link v-if="canSee('/loket-voucher')" to="/loket-voucher" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/loket-voucher' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" /></svg>
            Loket Voucher
          </router-link>

          <router-link v-if="canSee('/kelola-supplier')" to="/kelola-supplier" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/kelola-supplier' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
            Kelola Supplier
          </router-link>

          <router-link v-if="canSee('/pembelian')" to="/pembelian" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/pembelian' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" /></svg>
            {{ user?.nama_role === 'Admin Order' ? 'List Order Barang' : 'Gudang & Pembelian' }}
          </router-link>

          <router-link v-if="canSee('/mutasi-stok')" to="/mutasi-stok"
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/mutasi-stok' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4" /></svg>
            Mutasi Stok Gudang
          </router-link>

          <router-link v-if="canSee('/stock-opname')" to="/stock-opname"
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/stock-opname' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg>
            Stock Opname &amp; Rusak
          </router-link>

          <router-link v-if="canSee('/laporan-akuntansi')" to="/laporan-akuntansi" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/laporan-akuntansi' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
            Akuntansi & Laporan
          </router-link>

          <router-link v-if="canSee('/rekonsiliasi-kas')" to="/rekonsiliasi-kas"
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/rekonsiliasi-kas' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z" /></svg>
            Rekonsiliasi Kas
          </router-link>

          <router-link v-if="canSee('/kelola-pengguna')" to="/kelola-pengguna" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/kelola-pengguna' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" /></svg>
            Kelola Pengguna
          </router-link>
          
          <router-link v-if="canSee('/kasir-swalayan')" to="/kasir-swalayan" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/kasir-swalayan' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
            Kasir Swalayan
          </router-link>
          
          <router-link v-if="canSee('/kasir-grosir')" to="/kasir-grosir" 
            class="flex items-center gap-3 px-3 py-2.5 text-sm rounded-lg transition-colors"
            :class="route.path === '/kasir-grosir' ? 'bg-blue-600 text-white font-bold shadow-sm' : 'text-slate-600 font-medium hover:bg-slate-100'">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
            Kasir Grosir
          </router-link>
          
        </nav>
      </div>

      <!-- Profil Admin -->
      <div class="p-4 border-t border-slate-200" v-if="user">
        <div class="px-3 py-2.5 bg-slate-100 rounded-lg mb-2">
          <p class="text-sm font-bold text-slate-800 m-0">{{ user.nama_pengguna || user.username || 'Administrator' }}</p>
          <p class="text-xs text-slate-500 m-0">{{ user.nama_role || 'Akses Penuh' }}</p>
        </div>
        <button @click="prosesLogout" class="w-full flex items-center gap-3 px-3 py-2 text-sm font-medium text-slate-600 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" /></svg>
          Keluar
        </button>
      </div>
    </aside>

    <div class="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-white relative">
      <!-- Top Bar Mobile & Tablet (< 1024px) -->
      <div class="lg:hidden flex items-center justify-between gap-3 px-4 py-3 bg-white border-b border-slate-200 flex-shrink-0 print:hidden">
        <button
          type="button"
          data-testid="sidebar-toggle"
          @click="isSidebarOpen = !isSidebarOpen"
          aria-label="Buka menu navigasi"
          class="p-2 -ml-1 rounded-md text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        <div class="flex items-center gap-2 min-w-0 flex-1">
          <span class="text-sm font-bold text-slate-800 truncate">Koperasi Tribuana IV</span>
        </div>
        <span v-if="user" class="text-xs font-semibold text-slate-600 bg-slate-100 px-2.5 py-1 rounded-full truncate max-w-[140px]">
          {{ user.nama_role || user.username }}
        </span>
      </div>

      <div v-if="deniedPathNotice" class="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 py-2.5 flex justify-between items-center text-xs text-amber-800 flex-shrink-0">
        <span>{{ deniedPathNotice }}</span>
        <button @click="deniedPathNotice = ''" class="font-bold hover:underline ml-4">Tutup</button>
      </div>
      <slot></slot>
    </div>

  </div>
</template>