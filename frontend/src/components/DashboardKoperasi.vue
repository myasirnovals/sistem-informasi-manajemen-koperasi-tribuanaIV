<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../services/api';
import { useAuthStore } from '../stores/auth';
import { canAccessPath } from '../utils/rbac';
import { getItemLowStockStatus } from '../utils/stockOpname';

const authStore = useAuthStore();
const canOpenStockOpname = computed(() => canAccessPath(authStore.userRole, '/stock-opname'));

const userName = ref('Admin');

const ringkasan = ref({
  omzetSwalayan: 'Rp 0',
  omzetGrosir: 'Rp 0',
  totalOmzet: 'Rp 0',
  stokKritis: 0
});

const dataGrafik = ref([]);
const peringatanStok = ref([]);
const transaksiTerbaru = ref([]);

const fetchDashboardData = async () => {
  try {
    const response = await api.get('/dashboard');
    ringkasan.value = response.data.ringkasan;
    
    // Convert numerical values to percentages for the chart height
    // Find the max value to normalize
    let maxVal = 1;
    response.data.dataGrafik.forEach(g => {
      if (g.swalayan > maxVal) maxVal = g.swalayan;
      if (g.grosir > maxVal) maxVal = g.grosir;
    });

    dataGrafik.value = response.data.dataGrafik.map(g => ({
      hari: g.hari,
      swalayan: maxVal > 1 ? (g.swalayan / maxVal) * 100 : 0,
      grosir: maxVal > 1 ? (g.grosir / maxVal) * 100 : 0,
      tooltipSwalayan: g.swalayan,
      tooltipGrosir: g.grosir
    }));

    const peringatanStokData = response.data.peringatanStok.map((stok) => {
      const info = getItemLowStockStatus(stok);
      return {
        id_barang: stok.id_barang,
        nama: stok.nama,
        kode: stok.kode,
        stok_gudang: Number(stok.stok_gudang ?? 0),
        stok_swalayan: Number(stok.stok_swalayan ?? 0),
        stok_grosir: Number(stok.stok_grosir ?? 0),
        sisa: info.lowestStock,
        min: info.minStock,
        status: info.status,
        lokasiMenipis: info.lokasiMenipis,
      };
    });
    peringatanStok.value = peringatanStokData;
    transaksiTerbaru.value = response.data.transaksiTerbaru;
  } catch (error) {
    console.error('Error fetching dashboard data:', error);
  }
};

onMounted(() => {
  const userData = localStorage.getItem('user');
  if (userData) {
    const user = JSON.parse(userData);
    userName.value = user.nama_pengguna || user.username || 'Pengguna';
  }
  fetchDashboardData();
});
</script>

<template>
  <!-- PERHATIKAN: Tidak ada lagi <aside> (Sidebar), langsung <main> dengan w-full -->
  <main class="flex-1 flex flex-col h-full w-full bg-slate-50 overflow-y-auto">
    
    <!-- Header -->
    <header class="px-4 sm:px-8 py-5 sm:py-6">
      <h1 class="text-xl sm:text-2xl font-bold text-slate-800">Selamat datang, {{ userName }}</h1>
      <p class="text-sm text-slate-500 mt-1">Ringkasan penjualan dan operasional hari ini.</p>
    </header>

    <div class="px-4 sm:px-8 pb-8 flex flex-col gap-6">
      
      <!-- Baris 1: Kartu Ringkasan (Responsif 1 -> 2 -> 4 Kolom) -->
      <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 sm:gap-6">
        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div class="flex justify-between items-start mb-2">
            <span class="text-sm font-medium text-slate-500">Omzet Swalayan (Hari Ini)</span>
            <div class="bg-slate-100 p-1.5 rounded text-slate-500"><svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg></div>
          </div>
          <h3 class="text-2xl font-bold text-slate-800">{{ ringkasan.omzetSwalayan }}</h3>
          <p class="text-xs text-slate-400 mt-1">Penjualan eceran</p>
        </div>

        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div class="flex justify-between items-start mb-2">
            <span class="text-sm font-medium text-slate-500">Omzet Grosir (Hari Ini)</span>
            <div class="bg-slate-100 p-1.5 rounded text-slate-500"><svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg></div>
          </div>
          <h3 class="text-2xl font-bold text-slate-800">{{ ringkasan.omzetGrosir }}</h3>
          <p class="text-xs text-slate-400 mt-1">Penjualan partai</p>
        </div>

        <div class="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col justify-between">
          <div class="flex justify-between items-start mb-2">
            <span class="text-sm font-medium text-slate-500">Total Omzet (Hari Ini)</span>
            <div class="bg-slate-100 p-1.5 rounded text-slate-500"><svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg></div>
          </div>
          <h3 class="text-2xl font-bold text-slate-800">{{ ringkasan.totalOmzet }}</h3>
          <p class="text-xs text-slate-400 mt-1">Gabungan dua sektor</p>
        </div>

        <div class="bg-red-50 p-5 rounded-xl border border-red-200 shadow-sm flex flex-col justify-between">
          <div class="flex justify-between items-start mb-2">
            <span class="text-sm font-medium text-red-700">Stok Kritis</span>
            <div class="bg-red-100 p-1.5 rounded text-red-600"><svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg></div>
          </div>
          <h3 class="text-2xl font-bold text-red-700">{{ ringkasan.stokKritis }} item</h3>
          <p class="text-xs text-red-500 mt-1">Di bawah stok minimal</p>
        </div>
      </div>

      <!-- Baris 2: Grafik & Peringatan Stok (Responsif 1 -> 3 Kolom) -->
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        
        <!-- Grafik Batang (2 Kolom pada Desktop) -->
        <div class="lg:col-span-2 bg-white p-4 sm:p-6 rounded-xl border border-slate-200 shadow-sm">
          <h3 class="text-base font-bold text-slate-800 mb-1">Omzet per Sektor (7 hari terakhir)</h3>
          <div class="flex gap-4 items-center mb-6 text-xs font-medium">
            <div class="flex items-center gap-1.5 text-slate-500"><div class="w-2.5 h-2.5 rounded-full bg-blue-500"></div>Swalayan</div>
            <div class="flex items-center gap-1.5 text-slate-500"><div class="w-2.5 h-2.5 rounded-full bg-slate-300"></div>Grosir</div>
          </div>
          
          <div class="flex items-end justify-between h-48 pt-4 border-b border-slate-200">
            <div v-for="(item, index) in dataGrafik" :key="index" class="flex flex-col items-center gap-2 flex-1 h-full justify-end">
              <div class="flex gap-1 items-end h-full w-full justify-center">
                <!-- Bar Swalayan -->
                <div class="w-4 bg-blue-500 rounded-t-sm" :style="`height: ${item.swalayan}%`"></div>
                <!-- Bar Grosir -->
                <div class="w-4 bg-slate-300 rounded-t-sm" :style="`height: ${item.grosir}%`"></div>
              </div>
              <span class="text-xs text-slate-500">{{ item.hari }}</span>
            </div>
          </div>
        </div>

        <!-- Peringatan Stok (1 Kolom pada Desktop) -->
        <div class="lg:col-span-1 bg-white p-4 sm:p-6 rounded-xl border border-slate-200 shadow-sm">
          <div class="flex items-center justify-between gap-2 mb-4">
            <div class="flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
              <h3 class="text-base font-bold text-slate-800">Peringatan Stok</h3>
            </div>
            <router-link
              v-if="canOpenStockOpname"
              to="/stock-opname"
              class="text-xs font-bold text-blue-600 hover:underline whitespace-nowrap"
            >
              Stock Opname &rarr;
            </router-link>
          </div>
          <div v-if="peringatanStok.length === 0" class="py-8 text-center text-xs text-emerald-600 font-semibold">
            Seluruh stok berada di atas batas minimum.
          </div>
          <div v-else class="flex flex-col gap-3 max-h-[250px] overflow-y-auto pr-2">
            <div v-for="(stok, index) in peringatanStok" :key="stok.id_barang || index" class="border-b border-slate-100 pb-3 last:border-0">
              <div class="flex justify-between items-start gap-2 mb-1">
                <p class="text-sm font-semibold text-slate-800 leading-snug">{{ stok.nama }}</p>
                <span
                  class="text-[11px] font-bold px-2 py-0.5 rounded whitespace-nowrap"
                  :class="stok.status === 'Habis' ? 'text-red-700 bg-red-100' : 'text-amber-800 bg-amber-100'"
                >
                  {{ stok.status }} · {{ stok.sisa }}/{{ stok.min }}
                </span>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-1 text-[11px] text-slate-500">
                <span>{{ stok.kode || '-' }}</span>
                <div class="flex flex-wrap gap-1">
                  <span :class="stok.stok_gudang <= stok.min ? 'text-red-600 font-bold' : ''">G:{{ stok.stok_gudang }}</span>
                  <span :class="stok.stok_swalayan <= stok.min ? 'text-red-600 font-bold' : ''">S:{{ stok.stok_swalayan }}</span>
                  <span :class="stok.stok_grosir <= stok.min ? 'text-red-600 font-bold' : ''">Gr:{{ stok.stok_grosir }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Baris 3: Tabel Transaksi Terbaru -->
      <div class="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div class="p-6 border-b border-slate-200">
          <h3 class="text-base font-bold text-slate-800">Transaksi Terbaru</h3>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full text-left text-sm text-slate-600">
            <thead class="bg-slate-50 text-slate-500 uppercase font-bold text-xs">
              <tr>
                <th class="px-6 py-4">No. Nota</th>
                <th class="px-6 py-4">Waktu</th>
                <th class="px-6 py-4">Sektor</th>
                <th class="px-6 py-4">Kasir</th>
                <th class="px-6 py-4 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(trx, index) in transaksiTerbaru" :key="index" class="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                <td class="px-6 py-4 font-medium text-slate-800">{{ trx.nota }}</td>
                <td class="px-6 py-4">{{ trx.waktu }}</td>
                <td class="px-6 py-4">
                  <span class="px-2.5 py-1 rounded text-xs font-semibold" :class="trx.sektor === 'Swalayan' ? 'bg-blue-100 text-blue-700' : 'bg-slate-200 text-slate-700'">
                    {{ trx.sektor }}
                  </span>
                </td>
                <td class="px-6 py-4">{{ trx.kasir }}</td>
                <td class="px-6 py-4 text-right font-bold text-slate-800">{{ trx.total }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

    </div>
  </main>
</template>