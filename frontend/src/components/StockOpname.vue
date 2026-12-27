<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../services/api';
import {
  VALID_STOK_LOKASI,
  VALID_RUSAK_JENIS,
  getStockForLocation,
  getItemLowStockStatus,
  validateStockOpnameInput,
  validateBarangRusakInput,
} from '../utils/stockOpname';

const activeTab = ref('Stock Opname'); // 'Stock Opname' | 'Barang Rusak' | 'Peringatan & Kartu Stok'

// Master Barang untuk pemilihan
const daftarBarang = ref([]);
const searchBarang = ref('');
const isLoadingBarang = ref(false);

// State Form Stock Opname
const selectedOpnameItem = ref(null);
const formOpname = ref({
  lokasi: 'Gudang',
  stok_fisik: '',
  alasan: '',
});
const isSubmittingOpname = ref(false);

// State Form Barang Rusak / Kedaluwarsa
const selectedRusakItem = ref(null);
const formRusak = ref({
  lokasi: 'Gudang',
  jenis: 'Barang Rusak',
  jumlah: 1,
  tanggal_kedaluwarsa: '',
  alasan: '',
});
const isSubmittingRusak = ref(false);

// State Peringatan Dini & Riwayat Kartu Stok
const filterLokasiPeringatan = ref('');
const daftarPeringatan = ref([]);
const isLoadingPeringatan = ref(false);

const filterJenisRiwayat = ref('');
const filterLokasiRiwayat = ref('');
const daftarRiwayat = ref([]);
const isLoadingRiwayat = ref(false);

// Modal Notifikasi
const isNotifModalOpen = ref(false);
const notifTitle = ref('Pemberitahuan');
const notifMessage = ref('');
const tampilkanNotif = (title, message) => {
  notifTitle.value = title;
  notifMessage.value = message;
  isNotifModalOpen.value = true;
};
const tutupNotif = () => {
  isNotifModalOpen.value = false;
};

const formatDateTime = (val) => {
  if (!val) return '-';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return String(val);
  return dt.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const fetchBarang = async () => {
  isLoadingBarang.value = true;
  try {
    const res = await api.get('/barang?limit=10000');
    const items = Array.isArray(res.data?.data) ? res.data.data : (Array.isArray(res.data) ? res.data : []);
    daftarBarang.value = items;

    if (selectedOpnameItem.value) {
      const updated = items.find((b) => b.id_barang === selectedOpnameItem.value.id_barang);
      if (updated) selectedOpnameItem.value = updated;
    }
    if (selectedRusakItem.value) {
      const updated = items.find((b) => b.id_barang === selectedRusakItem.value.id_barang);
      if (updated) selectedRusakItem.value = updated;
    }
  } catch (error) {
    console.error('Error fetching barang for stock opname:', error);
  } finally {
    isLoadingBarang.value = false;
  }
};

const fetchPeringatanStok = async () => {
  isLoadingPeringatan.value = true;
  try {
    const params = new URLSearchParams();
    if (filterLokasiPeringatan.value) params.set('lokasi', filterLokasiPeringatan.value);
    const qs = params.toString();
    const res = await api.get(`/barang/peringatan-stok${qs ? `?${qs}` : ''}`);
    daftarPeringatan.value = Array.isArray(res.data?.data) ? res.data.data : [];
  } catch (error) {
    console.error('Error fetching peringatan stok:', error);
    daftarPeringatan.value = [];
  } finally {
    isLoadingPeringatan.value = false;
  }
};

const fetchRiwayatPenyesuaian = async () => {
  isLoadingRiwayat.value = true;
  try {
    const params = new URLSearchParams({ limit: '100' });
    if (filterJenisRiwayat.value) params.set('jenis', filterJenisRiwayat.value);
    if (filterLokasiRiwayat.value) params.set('lokasi', filterLokasiRiwayat.value);
    const res = await api.get(`/barang/opname?${params.toString()}`);
    daftarRiwayat.value = Array.isArray(res.data?.data) ? res.data.data : [];
  } catch (error) {
    console.error('Error fetching riwayat penyesuaian stok:', error);
    daftarRiwayat.value = [];
  } finally {
    isLoadingRiwayat.value = false;
  }
};

const filteredBarangList = computed(() => {
  const q = searchBarang.value.trim().toLowerCase();
  const list = !q
    ? daftarBarang.value
    : daftarBarang.value.filter((b) =>
        String(b.nama_barang || '').toLowerCase().includes(q) ||
        String(b.barcode || '').toLowerCase().includes(q) ||
        String(b.golongan || '').toLowerCase().includes(q)
      );
  return list.slice(0, 60);
});

const stokSistemOpname = computed(() => getStockForLocation(selectedOpnameItem.value, formOpname.value.lokasi));
const selisihOpname = computed(() => {
  if (formOpname.value.stok_fisik === '' || formOpname.value.stok_fisik === null || formOpname.value.stok_fisik === undefined) {
    return null;
  }
  const fisik = Number(formOpname.value.stok_fisik);
  if (!Number.isFinite(fisik)) return null;
  return fisik - stokSistemOpname.value;
});

const stokSistemRusak = computed(() => getStockForLocation(selectedRusakItem.value, formRusak.value.lokasi));

const pilihBarangOpname = (item) => {
  selectedOpnameItem.value = item;
  formOpname.value.stok_fisik = getStockForLocation(item, formOpname.value.lokasi);
};

const onChangeLokasiOpname = () => {
  if (selectedOpnameItem.value) {
    formOpname.value.stok_fisik = getStockForLocation(selectedOpnameItem.value, formOpname.value.lokasi);
  }
};

const pilihBarangRusak = (item) => {
  selectedRusakItem.value = item;
};

const bukaOpnameDariPeringatan = (item) => {
  const found = daftarBarang.value.find((b) => b.id_barang === item.id_barang) || item;
  selectedOpnameItem.value = found;
  const targetLoc = item.lokasi_menipis?.[0] || 'Gudang';
  formOpname.value.lokasi = VALID_STOK_LOKASI.includes(targetLoc) ? targetLoc : 'Gudang';
  formOpname.value.stok_fisik = getStockForLocation(found, formOpname.value.lokasi);
  formOpname.value.alasan = '';
  activeTab.value = 'Stock Opname';
};

const submitStockOpname = async () => {
  const check = validateStockOpnameInput({
    id_barang: selectedOpnameItem.value?.id_barang,
    lokasi: formOpname.value.lokasi,
    stok_fisik: formOpname.value.stok_fisik,
    alasan: formOpname.value.alasan,
  });
  if (!check.valid) {
    tampilkanNotif('Perhatian', check.message);
    return;
  }

  isSubmittingOpname.value = true;
  try {
    const res = await api.post('/barang/opname', check.payload);
    tampilkanNotif('Stock Opname Berhasil', res.data?.message || 'Hasil Stock Opname berhasil disimpan.');
    formOpname.value.alasan = '';
    await Promise.all([fetchBarang(), fetchPeringatanStok(), fetchRiwayatPenyesuaian()]);
  } catch (error) {
    console.error('Error submitting stock opname:', error);
    tampilkanNotif('Gagal Menyimpan', error.response?.data?.message || 'Gagal menyimpan hasil Stock Opname.');
  } finally {
    isSubmittingOpname.value = false;
  }
};

const submitBarangRusak = async () => {
  const check = validateBarangRusakInput({
    id_barang: selectedRusakItem.value?.id_barang,
    lokasi: formRusak.value.lokasi,
    jumlah: formRusak.value.jumlah,
    jenis: formRusak.value.jenis,
    alasan: formRusak.value.alasan,
    tanggal_kedaluwarsa: formRusak.value.tanggal_kedaluwarsa,
    currentStock: stokSistemRusak.value,
  });
  if (!check.valid) {
    tampilkanNotif('Perhatian', check.message);
    return;
  }

  isSubmittingRusak.value = true;
  try {
    const res = await api.post('/barang/rusak', check.payload);
    tampilkanNotif('Pencatatan Berhasil', res.data?.message || 'Pengurangan stok barang rusak/kedaluwarsa berhasil dicatat.');
    formRusak.value.jumlah = 1;
    formRusak.value.tanggal_kedaluwarsa = '';
    formRusak.value.alasan = '';
    await Promise.all([fetchBarang(), fetchPeringatanStok(), fetchRiwayatPenyesuaian()]);
  } catch (error) {
    console.error('Error submitting barang rusak:', error);
    tampilkanNotif('Gagal Mencatat', error.response?.data?.message || 'Gagal mencatat barang rusak/kedaluwarsa.');
  } finally {
    isSubmittingRusak.value = false;
  }
};

onMounted(() => {
  fetchBarang();
  fetchPeringatanStok();
  fetchRiwayatPenyesuaian();
});
</script>

<template>
  <main class="flex-1 flex flex-col h-full overflow-hidden bg-white w-full">
    <!-- Header -->
    <header class="px-4 sm:px-8 py-4 sm:py-6 border-b border-slate-200 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-3 flex-shrink-0 bg-white">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold text-slate-800">Stock Opname &amp; Barang Rusak</h1>
        <p class="text-xs sm:text-sm text-slate-500 mt-1">
          Penyesuaian stok fisik, pencatatan barang rusak/kedaluwarsa pada kartu stok, dan peringatan dini stok minimum.
        </p>
      </div>
      <div class="flex flex-wrap bg-slate-100 p-1 rounded-lg gap-1 max-w-full">
        <button
          type="button"
          @click="activeTab = 'Stock Opname'"
          :class="activeTab === 'Stock Opname' ? 'bg-white shadow-sm font-bold text-slate-800' : 'text-slate-500 hover:text-slate-700'"
          class="px-3 py-1.5 rounded-md text-xs sm:text-sm whitespace-nowrap transition-all"
        >
          Stock Opname
        </button>
        <button
          type="button"
          @click="activeTab = 'Barang Rusak'"
          :class="activeTab === 'Barang Rusak' ? 'bg-red-600 text-white shadow-sm font-bold' : 'text-slate-500 hover:text-slate-700'"
          class="px-3 py-1.5 rounded-md text-xs sm:text-sm whitespace-nowrap transition-all"
        >
          Barang Rusak / Kedaluwarsa
        </button>
        <button
          type="button"
          @click="activeTab = 'Peringatan & Kartu Stok'; fetchPeringatanStok(); fetchRiwayatPenyesuaian()"
          :class="activeTab === 'Peringatan & Kartu Stok' ? 'bg-blue-600 text-white shadow-sm font-bold' : 'text-slate-500 hover:text-slate-700'"
          class="px-3 py-1.5 rounded-md text-xs sm:text-sm whitespace-nowrap transition-all flex items-center gap-1.5"
        >
          <span>Peringatan &amp; Kartu Stok</span>
          <span
            v-if="daftarPeringatan.length > 0"
            class="px-1.5 py-0.5 rounded-full text-[10px] font-bold"
            :class="activeTab === 'Peringatan & Kartu Stok' ? 'bg-white text-blue-700' : 'bg-red-500 text-white'"
          >
            {{ daftarPeringatan.length }}
          </span>
        </button>
      </div>
    </header>

    <div class="flex-1 overflow-auto bg-slate-50 p-4 sm:p-6 lg:p-8">
      <!-- ==============================================
           TAB 1: STOCK OPNAME (PENYESUAIAN FISIK)
           ============================================== -->
      <div v-if="activeTab === 'Stock Opname'" class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <!-- Daftar Barang -->
        <section class="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden max-h-[680px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap gap-2 items-center justify-between">
            <input
              type="text"
              v-model="searchBarang"
              placeholder="Cari nama barang, barcode, atau golongan..."
              class="flex-1 min-w-[180px] border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-blue-600"
            >
            <button
              type="button"
              @click="fetchBarang"
              class="bg-slate-800 hover:bg-slate-900 text-white font-semibold px-3 py-2 rounded-md text-xs whitespace-nowrap"
            >
              Segarkan
            </button>
          </div>
          <div class="flex-1 overflow-x-auto overflow-y-auto">
            <table class="w-full text-left text-xs sm:text-sm text-slate-600">
              <thead class="bg-slate-100 text-slate-700 uppercase font-bold text-[10px] border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-3">Barang</th>
                  <th class="px-3 py-3 text-center">Gudang</th>
                  <th class="px-3 py-3 text-center">Swalayan</th>
                  <th class="px-3 py-3 text-center">Grosir</th>
                  <th class="px-3 py-3 text-center">Min</th>
                  <th class="px-3 py-3 text-center">Pilih</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingBarang">
                  <td colspan="6" class="px-4 py-10 text-center text-slate-400">Memuat daftar barang...</td>
                </tr>
                <tr v-else-if="filteredBarangList.length === 0">
                  <td colspan="6" class="px-4 py-10 text-center text-slate-400">Barang tidak ditemukan.</td>
                </tr>
                <tr
                  v-else
                  v-for="item in filteredBarangList"
                  :key="item.id_barang"
                  @click="pilihBarangOpname(item)"
                  class="border-b border-slate-100 cursor-pointer transition-colors"
                  :class="selectedOpnameItem?.id_barang === item.id_barang ? 'bg-blue-50' : 'hover:bg-slate-50'"
                >
                  <td class="px-4 py-2.5">
                    <div class="font-semibold text-slate-800 flex flex-wrap items-center gap-1.5">
                      <span>{{ item.nama_barang }}</span>
                      <span
                        v-if="getItemLowStockStatus(item).isLow"
                        class="px-1.5 py-0.5 rounded text-[10px] font-bold"
                        :class="getItemLowStockStatus(item).status === 'Habis' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'"
                      >
                        {{ getItemLowStockStatus(item).status }}
                      </span>
                    </div>
                    <div class="text-[11px] text-slate-400">{{ item.barcode || '-' }}</div>
                  </td>
                  <td class="px-3 py-2.5 text-center font-bold" :class="Number(item.stok_gudang) <= Number(item.stok_minimal || 10) ? 'text-red-600' : 'text-slate-700'">{{ item.stok_gudang || 0 }}</td>
                  <td class="px-3 py-2.5 text-center font-bold" :class="Number(item.stok_swalayan) <= Number(item.stok_minimal || 10) ? 'text-red-600' : 'text-slate-700'">{{ item.stok_swalayan || 0 }}</td>
                  <td class="px-3 py-2.5 text-center font-bold" :class="Number(item.stok_grosir) <= Number(item.stok_minimal || 10) ? 'text-red-600' : 'text-slate-700'">{{ item.stok_grosir || 0 }}</td>
                  <td class="px-3 py-2.5 text-center text-slate-500">{{ item.stok_minimal || 10 }}</td>
                  <td class="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      @click.stop="pilihBarangOpname(item)"
                      class="px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap"
                      :class="selectedOpnameItem?.id_barang === item.id_barang ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-blue-100'"
                    >
                      Pilih
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Form Koreksi Stock Opname -->
        <section class="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-sm p-5 h-fit flex flex-col gap-4">
          <div class="border-b border-slate-100 pb-3">
            <h2 class="text-base font-bold text-slate-800">Form Penyesuaian Stock Opname</h2>
            <p class="text-xs text-slate-500">Samakan kuantitas stok sistem dengan hasil penghitungan fisik di lapangan.</p>
          </div>

          <div v-if="!selectedOpnameItem" class="py-10 text-center text-xs text-slate-400 border-2 border-dashed border-slate-200 rounded-lg">
            Pilih salah satu barang dari daftar di samping kiri untuk melakukan Stock Opname.
          </div>

          <form v-else @submit.prevent="submitStockOpname" class="flex flex-col gap-4">
            <div class="bg-blue-50 border border-blue-100 rounded-lg p-3.5 text-xs space-y-1">
              <div class="font-bold text-sm text-blue-900">{{ selectedOpnameItem.nama_barang }}</div>
              <div class="text-blue-700">Barcode: {{ selectedOpnameItem.barcode || '-' }} · Batas Minimal: {{ selectedOpnameItem.stok_minimal || 10 }}</div>
            </div>

            <div>
              <label for="opname-lokasi" class="block text-xs font-semibold text-slate-700 mb-1">Lokasi Stok</label>
              <select
                id="opname-lokasi"
                v-model="formOpname.lokasi"
                @change="onChangeLokasiOpname"
                class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-blue-600"
              >
                <option v-for="loc in VALID_STOK_LOKASI" :key="loc" :value="loc">{{ loc }}</option>
              </select>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div class="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <span class="text-[11px] text-slate-500 block">Stok Sistem ({{ formOpname.lokasi }})</span>
                <span class="text-xl font-black text-slate-800">{{ stokSistemOpname }}</span>
              </div>
              <div>
                <label for="opname-stok-fisik" class="block text-xs font-semibold text-slate-700 mb-1">Stok Fisik (Hitung) *</label>
                <input
                  id="opname-stok-fisik"
                  type="number"
                  min="0"
                  step="1"
                  v-model.number="formOpname.stok_fisik"
                  class="w-full border border-slate-300 px-3 py-2 rounded-md text-base font-bold text-slate-800 focus:outline-none focus:border-blue-600"
                  required
                >
              </div>
            </div>

            <div
              v-if="selisihOpname !== null"
              class="rounded-lg p-3 border text-xs flex justify-between items-center font-bold"
              :class="selisihOpname === 0 ? 'bg-slate-50 border-slate-200 text-slate-700' : (selisihOpname > 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700')"
            >
              <span>Selisih Penyesuaian:</span>
              <span class="text-sm">
                {{ selisihOpname > 0 ? `+${selisihOpname} (Lebih)` : (selisihOpname < 0 ? `${selisihOpname} (Kurang)` : '0 (Sesuai)') }}
              </span>
            </div>

            <div>
              <label for="opname-alasan" class="block text-xs font-semibold text-slate-700 mb-1">Alasan / Catatan Koreksi *</label>
              <textarea
                id="opname-alasan"
                v-model="formOpname.alasan"
                rows="3"
                placeholder="Contoh: Hasil Stock Opname rutin akhir bulan Desember"
                class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600"
                required
              ></textarea>
            </div>

            <button
              type="submit"
              :disabled="isSubmittingOpname"
              class="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-md text-sm shadow-sm transition-colors disabled:opacity-50"
            >
              {{ isSubmittingOpname ? 'Menyimpan...' : 'Simpan Hasil Stock Opname' }}
            </button>
          </form>
        </section>
      </div>

      <!-- ==============================================
           TAB 2: PENCATATAN BARANG RUSAK / KEDALUWARSA
           ============================================== -->
      <div v-else-if="activeTab === 'Barang Rusak'" class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <!-- Daftar Barang -->
        <section class="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden max-h-[680px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap gap-2 items-center justify-between">
            <input
              type="text"
              v-model="searchBarang"
              placeholder="Cari barang yang rusak atau kedaluwarsa..."
              class="flex-1 min-w-[180px] border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-red-500"
            >
            <button
              type="button"
              @click="fetchBarang"
              class="bg-slate-800 hover:bg-slate-900 text-white font-semibold px-3 py-2 rounded-md text-xs whitespace-nowrap"
            >
              Segarkan
            </button>
          </div>
          <div class="flex-1 overflow-x-auto overflow-y-auto">
            <table class="w-full text-left text-xs sm:text-sm text-slate-600">
              <thead class="bg-slate-100 text-slate-700 uppercase font-bold text-[10px] border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-3">Barang</th>
                  <th class="px-3 py-3 text-center">Gudang</th>
                  <th class="px-3 py-3 text-center">Swalayan</th>
                  <th class="px-3 py-3 text-center">Grosir</th>
                  <th class="px-3 py-3 text-center">Pilih</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingBarang">
                  <td colspan="5" class="px-4 py-10 text-center text-slate-400">Memuat daftar barang...</td>
                </tr>
                <tr v-else-if="filteredBarangList.length === 0">
                  <td colspan="5" class="px-4 py-10 text-center text-slate-400">Barang tidak ditemukan.</td>
                </tr>
                <tr
                  v-else
                  v-for="item in filteredBarangList"
                  :key="item.id_barang"
                  @click="pilihBarangRusak(item)"
                  class="border-b border-slate-100 cursor-pointer transition-colors"
                  :class="selectedRusakItem?.id_barang === item.id_barang ? 'bg-red-50' : 'hover:bg-slate-50'"
                >
                  <td class="px-4 py-2.5">
                    <div class="font-semibold text-slate-800">{{ item.nama_barang }}</div>
                    <div class="text-[11px] text-slate-400">{{ item.barcode || '-' }}</div>
                  </td>
                  <td class="px-3 py-2.5 text-center font-bold">{{ item.stok_gudang || 0 }}</td>
                  <td class="px-3 py-2.5 text-center font-bold">{{ item.stok_swalayan || 0 }}</td>
                  <td class="px-3 py-2.5 text-center font-bold">{{ item.stok_grosir || 0 }}</td>
                  <td class="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      @click.stop="pilihBarangRusak(item)"
                      class="px-2.5 py-1 rounded text-xs font-bold whitespace-nowrap"
                      :class="selectedRusakItem?.id_barang === item.id_barang ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-red-100'"
                    >
                      Pilih
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Form Pencatatan Barang Rusak / Kedaluwarsa -->
        <section class="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-sm p-5 h-fit flex flex-col gap-4">
          <div class="border-b border-red-100 pb-3">
            <h2 class="text-base font-bold text-red-700">Form Pengurangan Barang Rusak / Kedaluwarsa</h2>
            <p class="text-xs text-slate-500">Pengurangan stok dicatat terpisah pada kartu stok agar tidak bercampur dengan penjualan kasir.</p>
          </div>

          <div v-if="!selectedRusakItem" class="py-10 text-center text-xs text-slate-400 border-2 border-dashed border-slate-200 rounded-lg">
            Pilih barang dari tabel di kiri untuk mencatat penghapusan stok rusak atau kedaluwarsa.
          </div>

          <form v-else @submit.prevent="submitBarangRusak" class="flex flex-col gap-4">
            <div class="bg-red-50 border border-red-100 rounded-lg p-3.5 text-xs space-y-1">
              <div class="font-bold text-sm text-red-900">{{ selectedRusakItem.nama_barang }}</div>
              <div class="text-red-700">Stok tersedia di {{ formRusak.lokasi }}: <strong>{{ stokSistemRusak }} unit</strong></div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="rusak-jenis" class="block text-xs font-semibold text-slate-700 mb-1">Kategori Kerusakan *</label>
                <select
                  id="rusak-jenis"
                  v-model="formRusak.jenis"
                  class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-red-500"
                >
                  <option v-for="j in VALID_RUSAK_JENIS" :key="j" :value="j">{{ j }}</option>
                </select>
              </div>
              <div>
                <label for="rusak-lokasi" class="block text-xs font-semibold text-slate-700 mb-1">Lokasi Stok *</label>
                <select
                  id="rusak-lokasi"
                  v-model="formRusak.lokasi"
                  class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-red-500"
                >
                  <option v-for="loc in VALID_STOK_LOKASI" :key="loc" :value="loc">{{ loc }}</option>
                </select>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="rusak-jumlah" class="block text-xs font-semibold text-slate-700 mb-1">Jumlah Unit *</label>
                <input
                  id="rusak-jumlah"
                  type="number"
                  min="1"
                  :max="Math.max(1, stokSistemRusak)"
                  step="1"
                  v-model.number="formRusak.jumlah"
                  class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm font-bold focus:outline-none focus:border-red-500"
                  required
                >
              </div>
              <div>
                <label for="rusak-tgl-exp" class="block text-xs font-semibold text-slate-700 mb-1">
                  Tgl Kedaluwarsa <span class="text-slate-400 font-normal">(Opsional)</span>
                </label>
                <input
                  id="rusak-tgl-exp"
                  type="date"
                  v-model="formRusak.tanggal_kedaluwarsa"
                  class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-red-500"
                >
              </div>
            </div>

            <div>
              <label for="rusak-alasan" class="block text-xs font-semibold text-slate-700 mb-1">Alasan / Keterangan *</label>
              <textarea
                id="rusak-alasan"
                v-model="formRusak.alasan"
                rows="3"
                placeholder="Contoh: Kemasan bocor / melewati tanggal kedaluwarsa"
                class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-red-500"
                required
              ></textarea>
            </div>

            <button
              type="submit"
              :disabled="isSubmittingRusak || stokSistemRusak <= 0"
              class="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2.5 px-4 rounded-md text-sm shadow-sm transition-colors disabled:opacity-50"
            >
              {{ isSubmittingRusak ? 'Mencatat...' : 'Catat Pengurangan Stok' }}
            </button>
          </form>
        </section>
      </div>

      <!-- ==============================================
           TAB 3: PERINGATAN DINI STOK & RIWAYAT KARTU STOK
           ============================================== -->
      <div v-else class="flex flex-col gap-6">
        <!-- Peringatan Dini Stok Minimum -->
        <section class="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div class="p-4 border-b border-slate-200 bg-red-50/70 flex flex-wrap justify-between items-center gap-3">
            <div>
              <h2 class="font-bold text-sm sm:text-base text-red-800">
                Peringatan Dini Stok Minimum ({{ daftarPeringatan.length }} Barang)
              </h2>
              <p class="text-xs text-red-700">Daftar barang aktif yang stoknya berada pada atau di bawah batas stok minimal.</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <select
                v-model="filterLokasiPeringatan"
                @change="fetchPeringatanStok"
                class="border border-slate-300 px-3 py-1.5 rounded-md text-xs bg-white"
              >
                <option value="">Semua Lokasi</option>
                <option v-for="loc in VALID_STOK_LOKASI" :key="loc" :value="loc">{{ loc }}</option>
              </select>
              <button
                type="button"
                @click="fetchPeringatanStok"
                class="bg-red-600 hover:bg-red-700 text-white font-semibold px-3 py-1.5 rounded-md text-xs whitespace-nowrap"
              >
                Segarkan
              </button>
            </div>
          </div>

          <div class="overflow-x-auto max-h-[340px]">
            <table class="w-full text-left text-xs text-slate-600">
              <thead class="bg-slate-100 text-slate-700 uppercase font-bold text-[10px] border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-2.5">Barang</th>
                  <th class="px-3 py-2.5 text-center">Status</th>
                  <th class="px-3 py-2.5 text-center">Gudang</th>
                  <th class="px-3 py-2.5 text-center">Swalayan</th>
                  <th class="px-3 py-2.5 text-center">Grosir</th>
                  <th class="px-3 py-2.5 text-center">Minimal</th>
                  <th class="px-3 py-2.5">Lokasi Menipis</th>
                  <th class="px-3 py-2.5 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingPeringatan">
                  <td colspan="8" class="px-4 py-8 text-center text-slate-400">Memuat peringatan stok...</td>
                </tr>
                <tr v-else-if="daftarPeringatan.length === 0">
                  <td colspan="8" class="px-4 py-8 text-center text-emerald-600 font-semibold">Seluruh stok barang berada di atas batas minimum.</td>
                </tr>
                <tr v-else v-for="row in daftarPeringatan" :key="row.id_barang" class="border-b border-slate-100 hover:bg-red-50/30">
                  <td class="px-4 py-2.5">
                    <div class="font-bold text-slate-800">{{ row.nama_barang }}</div>
                    <div class="text-[10px] text-slate-400">{{ row.barcode || '-' }} · {{ row.golongan || '-' }}</div>
                  </td>
                  <td class="px-3 py-2.5 text-center">
                    <span
                      class="px-2 py-0.5 rounded text-[10px] font-bold"
                      :class="row.status_peringatan === 'Habis' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'"
                    >
                      {{ row.status_peringatan }}
                    </span>
                  </td>
                  <td class="px-3 py-2.5 text-center font-bold" :class="Number(row.stok_gudang) <= Number(row.stok_minimal) ? 'text-red-600' : ''">{{ row.stok_gudang }}</td>
                  <td class="px-3 py-2.5 text-center font-bold" :class="Number(row.stok_swalayan) <= Number(row.stok_minimal) ? 'text-red-600' : ''">{{ row.stok_swalayan }}</td>
                  <td class="px-3 py-2.5 text-center font-bold" :class="Number(row.stok_grosir) <= Number(row.stok_minimal) ? 'text-red-600' : ''">{{ row.stok_grosir }}</td>
                  <td class="px-3 py-2.5 text-center font-semibold text-slate-500">{{ row.stok_minimal }}</td>
                  <td class="px-3 py-2.5">
                    <div class="flex flex-wrap gap-1">
                      <span
                        v-for="loc in row.lokasi_menipis"
                        :key="loc"
                        class="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-semibold"
                      >
                        {{ loc }}
                      </span>
                    </div>
                  </td>
                  <td class="px-3 py-2.5 text-center">
                    <button
                      type="button"
                      @click="bukaOpnameDariPeringatan(row)"
                      class="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-2.5 py-1 rounded text-[11px] whitespace-nowrap"
                    >
                      Opname
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <!-- Riwayat Kartu Stok / Penyesuaian -->
        <section class="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap justify-between items-center gap-3">
            <div>
              <h2 class="font-bold text-sm sm:text-base text-slate-800">Riwayat Kartu Stok &amp; Penyesuaian</h2>
              <p class="text-xs text-slate-500">Log audit Stock Opname, Barang Rusak, dan Kedaluwarsa.</p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <select
                v-model="filterJenisRiwayat"
                @change="fetchRiwayatPenyesuaian"
                class="border border-slate-300 px-3 py-1.5 rounded-md text-xs bg-white"
              >
                <option value="">Semua Jenis</option>
                <option value="Stock Opname">Stock Opname</option>
                <option value="Barang Rusak">Barang Rusak</option>
                <option value="Kedaluwarsa">Kedaluwarsa</option>
              </select>
              <select
                v-model="filterLokasiRiwayat"
                @change="fetchRiwayatPenyesuaian"
                class="border border-slate-300 px-3 py-1.5 rounded-md text-xs bg-white"
              >
                <option value="">Semua Lokasi</option>
                <option v-for="loc in VALID_STOK_LOKASI" :key="loc" :value="loc">{{ loc }}</option>
              </select>
            </div>
          </div>

          <div class="overflow-x-auto max-h-[420px]">
            <table class="w-full text-left text-xs text-slate-600">
              <thead class="bg-slate-100 text-slate-700 uppercase font-bold text-[10px] border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-2.5">Kode</th>
                  <th class="px-3 py-2.5">Waktu</th>
                  <th class="px-3 py-2.5">Jenis</th>
                  <th class="px-3 py-2.5">Barang</th>
                  <th class="px-3 py-2.5 text-center">Lokasi</th>
                  <th class="px-3 py-2.5 text-center">Sistem &rarr; Fisik</th>
                  <th class="px-3 py-2.5 text-center">Selisih</th>
                  <th class="px-3 py-2.5">Alasan / Tgl Exp</th>
                  <th class="px-3 py-2.5">Petugas</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingRiwayat">
                  <td colspan="9" class="px-4 py-8 text-center text-slate-400">Memuat riwayat kartu stok...</td>
                </tr>
                <tr v-else-if="daftarRiwayat.length === 0">
                  <td colspan="9" class="px-4 py-8 text-center text-slate-400">Belum ada catatan penyesuaian stok.</td>
                </tr>
                <tr v-else v-for="log in daftarRiwayat" :key="log.id_penyesuaian" class="border-b border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-2.5 font-mono font-bold text-blue-700 whitespace-nowrap">{{ log.kode_penyesuaian }}</td>
                  <td class="px-3 py-2.5 whitespace-nowrap">{{ formatDateTime(log.created_at) }}</td>
                  <td class="px-3 py-2.5 whitespace-nowrap">
                    <span
                      class="px-2 py-0.5 rounded text-[10px] font-bold"
                      :class="
                        log.jenis_penyesuaian === 'Stock Opname'
                          ? 'bg-blue-100 text-blue-700'
                          : (log.jenis_penyesuaian === 'Kedaluwarsa' ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-700')
                      "
                    >
                      {{ log.jenis_penyesuaian }}
                    </span>
                  </td>
                  <td class="px-3 py-2.5 font-semibold text-slate-800">{{ log.snapshot_nama_barang }}</td>
                  <td class="px-3 py-2.5 text-center font-semibold">{{ log.lokasi }}</td>
                  <td class="px-3 py-2.5 text-center whitespace-nowrap">{{ log.stok_sistem }} &rarr; <strong>{{ log.stok_fisik }}</strong></td>
                  <td class="px-3 py-2.5 text-center font-bold whitespace-nowrap" :class="Number(log.selisih) < 0 ? 'text-red-600' : (Number(log.selisih) > 0 ? 'text-emerald-600' : 'text-slate-500')">
                    {{ Number(log.selisih) > 0 ? `+${log.selisih}` : log.selisih }}
                  </td>
                  <td class="px-3 py-2.5">
                    <div>{{ log.alasan }}</div>
                    <div v-if="log.tanggal_kedaluwarsa" class="text-[10px] text-amber-700 font-semibold">
                      Exp: {{ String(log.tanggal_kedaluwarsa).slice(0, 10) }}
                    </div>
                  </td>
                  <td class="px-3 py-2.5 whitespace-nowrap">{{ log.nama_petugas }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>

    <!-- MODAL NOTIFIKASI -->
    <div v-if="isNotifModalOpen" class="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-sm rounded-xl shadow-xl p-6 text-center space-y-3">
        <h3 class="font-bold text-lg text-slate-800">{{ notifTitle }}</h3>
        <p class="text-sm text-slate-600">{{ notifMessage }}</p>
        <button type="button" @click="tutupNotif" class="px-6 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-md w-full">
          Tutup
        </button>
      </div>
    </div>
  </main>
</template>
