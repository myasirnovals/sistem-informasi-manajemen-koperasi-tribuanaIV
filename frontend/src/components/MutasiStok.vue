<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../services/api';
import { KOP_RESMI } from '../utils/laporanExport';

const activeTab = ref('Mutasi Baru'); // 'Mutasi Baru' | 'Riwayat Mutasi'
const isLoadingBarang = ref(false);
const isLoadingRiwayat = ref(false);
const isSubmitting = ref(false);
const errorMessage = ref('');

// Filter Barang Gudang
const searchQuery = ref('');
const hanyaStokGudang = ref(true);
const hanyaStokKritis = ref(false);
const daftarBarang = ref([]);

// Riwayat Bukti Mutasi
const daftarRiwayat = ref([]);
const filterTujuanRiwayat = ref('');
const searchRiwayat = ref('');

// Form Mutasi Terpilih
const barangTerpilih = ref(null);
const formMutasi = ref({
  jumlah: 1,
  tujuan: 'Swalayan',
  catatan: ''
});

// Modal Bukti Mutasi & Notifikasi
const isBuktiModalOpen = ref(false);
const buktiMutasiAktif = ref(null);
const isNotifModalOpen = ref(false);
const notifTitle = ref('Pemberitahuan');
const notifMessage = ref('');

const tampilkanNotif = (title, message) => {
  notifTitle.value = title;
  notifMessage.value = message;
  isNotifModalOpen.value = true;
};

const fetchBarangGudang = async () => {
  try {
    isLoadingBarang.value = true;
    errorMessage.value = '';
    const params = new URLSearchParams({
      page: '1',
      limit: '100',
      search: searchQuery.value.trim(),
      ada_stok_gudang: hanyaStokGudang.value ? 'true' : '',
      stok_menipis: hanyaStokKritis.value ? 'true' : ''
    });
    const res = await api.get(`/barang?${params.toString()}`);
    daftarBarang.value = res.data.data || res.data || [];
  } catch (err) {
    console.error('Error fetching barang gudang:', err);
    errorMessage.value = err.response?.data?.message || 'Gagal memuat daftar barang gudang.';
  } finally {
    isLoadingBarang.value = false;
  }
};

const fetchRiwayatMutasi = async () => {
  try {
    isLoadingRiwayat.value = true;
    const params = new URLSearchParams({ limit: '50' });
    if (filterTujuanRiwayat.value) params.set('tujuan', filterTujuanRiwayat.value);
    if (searchRiwayat.value.trim()) params.set('search', searchRiwayat.value.trim());

    const res = await api.get(`/barang/mutasi?${params.toString()}`);
    daftarRiwayat.value = res.data.data || [];
  } catch (err) {
    console.error('Error fetching riwayat mutasi:', err);
  } finally {
    isLoadingRiwayat.value = false;
  }
};

const pilihBarang = (item) => {
  barangTerpilih.value = item;
  formMutasi.value = {
    jumlah: item.stok_gudang > 0 ? 1 : 0,
    tujuan: Number(item.stok_swalayan || 0) <= Number(item.stok_minimal || 10) ? 'Swalayan' : 'Grosir',
    catatan: ''
  };
};

const isiSemuaGudang = () => {
  if (!barangTerpilih.value) return;
  formMutasi.value.jumlah = Number(barangTerpilih.value.stok_gudang || 0);
};

const previewStok = computed(() => {
  if (!barangTerpilih.value) return null;
  const jumlah = Number(formMutasi.value.jumlah) || 0;
  const gudangAwal = Number(barangTerpilih.value.stok_gudang || 0);
  const tujuanAwal = formMutasi.value.tujuan === 'Swalayan'
    ? Number(barangTerpilih.value.stok_swalayan || 0)
    : Number(barangTerpilih.value.stok_grosir || 0);

  return {
    gudangAwal,
    gudangAkhir: gudangAwal - jumlah,
    tujuanAwal,
    tujuanAkhir: tujuanAwal + jumlah,
    satuanTujuan: formMutasi.value.tujuan === 'Swalayan'
      ? (barangTerpilih.value.satuan_swalayan || 'Pcs')
      : (barangTerpilih.value.satuan_grosir || 'Dus')
  };
});

const jumlahValid = computed(() => {
  if (!barangTerpilih.value) return false;
  const j = Number(formMutasi.value.jumlah);
  return Number.isInteger(j) && j > 0 && j <= Number(barangTerpilih.value.stok_gudang || 0);
});

const prosesMutasi = async () => {
  if (!barangTerpilih.value) {
    return tampilkanNotif('Peringatan', 'Pilih barang dari tabel gudang terlebih dahulu.');
  }
  const j = Number(formMutasi.value.jumlah);
  if (!Number.isInteger(j) || j <= 0) {
    return tampilkanNotif('Validasi Gagal', 'Jumlah mutasi harus berupa bilangan bulat lebih dari 0.');
  }
  if (j > Number(barangTerpilih.value.stok_gudang || 0)) {
    return tampilkanNotif('Stok Tidak Cukup', 'Jumlah mutasi melebihi stok Gudang Utama yang tersedia.');
  }

  try {
    isSubmitting.value = true;
    const res = await api.post('/barang/mutasi', {
      id_barang: barangTerpilih.value.id_barang,
      jumlah: j,
      tujuan: formMutasi.value.tujuan,
      catatan: formMutasi.value.catatan
    });

    buktiMutasiAktif.value = res.data.bukti_mutasi || null;
    if (buktiMutasiAktif.value) {
      isBuktiModalOpen.value = true;
    } else {
      tampilkanNotif('Berhasil', res.data.message || 'Mutasi stok berhasil dilakukan.');
    }

    await Promise.all([fetchBarangGudang(), fetchRiwayatMutasi()]);

    // Perbarui referensi barang terpilih dengan stok terbaru
    const updated = daftarBarang.value.find((b) => b.id_barang === barangTerpilih.value.id_barang);
    if (updated) {
      barangTerpilih.value = updated;
      formMutasi.value.jumlah = updated.stok_gudang > 0 ? 1 : 0;
      formMutasi.value.catatan = '';
    } else {
      barangTerpilih.value = null;
    }
  } catch (err) {
    console.error('Error proses mutasi:', err);
    tampilkanNotif('Gagal Mutasi', err.response?.data?.message || 'Terjadi kesalahan saat memproses mutasi.');
  } finally {
    isSubmitting.value = false;
  }
};

const bukaBukti = (item) => {
  buktiMutasiAktif.value = item;
  isBuktiModalOpen.value = true;
};

const cetakBukti = () => {
  window.print();
};

const formatDateTime = (val) => {
  if (!val) return '-';
  return new Date(val).toLocaleString('id-ID', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

onMounted(() => {
  fetchBarangGudang();
  fetchRiwayatMutasi();
});
</script>

<template>
  <main class="flex-1 flex flex-col h-full overflow-hidden bg-white w-full">
    <header class="px-4 sm:px-8 py-4 sm:py-6 border-b border-slate-200 flex flex-col md:flex-row justify-between items-start md:items-center gap-3 flex-shrink-0 bg-white print:hidden">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold text-slate-800">Mutasi Stok Gudang ke Toko</h1>
        <p class="text-xs sm:text-sm text-slate-500 mt-1">Pemindahan stok dari Gudang Utama ke rak Swalayan atau Grosir disertai bukti mutasi.</p>
      </div>
      <div class="flex flex-wrap bg-slate-100 p-1 rounded-lg gap-1 max-w-full">
        <button
          @click="activeTab = 'Mutasi Baru'"
          :class="activeTab === 'Mutasi Baru' ? 'bg-white shadow-sm font-bold text-slate-800' : 'text-slate-500 hover:text-slate-700'"
          class="px-3 py-2 rounded-md text-xs sm:text-sm whitespace-nowrap transition-all"
        >
          Form Mutasi Stok
        </button>
        <button
          @click="activeTab = 'Riwayat Mutasi'; fetchRiwayatMutasi()"
          :class="activeTab === 'Riwayat Mutasi' ? 'bg-white shadow-sm font-bold text-slate-800' : 'text-slate-500 hover:text-slate-700'"
          class="px-3 py-2 rounded-md text-xs sm:text-sm whitespace-nowrap transition-all"
        >
          Riwayat & Bukti Mutasi
        </button>
      </div>
    </header>

    <div class="flex-1 overflow-auto bg-slate-50 p-4 sm:p-8 print:hidden">
      <!-- TAB 1: FORM MUTASI BARU -->
      <div v-if="activeTab === 'Mutasi Baru'" class="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full">
        <!-- Daftar Barang Gudang -->
        <div class="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden min-h-[420px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap gap-3 items-center justify-between">
            <div class="relative flex-1 min-w-[200px]">
              <input
                type="text"
                v-model="searchQuery"
                @keyup.enter="fetchBarangGudang"
                placeholder="Cari nama barang / barcode... (Enter)"
                class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-blue-600"
              >
            </div>
            <label class="text-xs font-semibold text-slate-600 flex items-center gap-1.5 bg-white px-3 py-2 border border-slate-300 rounded-md cursor-pointer">
              <input type="checkbox" v-model="hanyaStokGudang" @change="fetchBarangGudang" class="rounded text-blue-600">
              Stok Gudang &gt; 0
            </label>
            <label class="text-xs font-semibold text-slate-600 flex items-center gap-1.5 bg-white px-3 py-2 border border-slate-300 rounded-md cursor-pointer">
              <input type="checkbox" v-model="hanyaStokKritis" @change="fetchBarangGudang" class="rounded text-blue-600">
              Toko Kritis
            </label>
            <button @click="fetchBarangGudang" class="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3 py-2 rounded-md text-xs whitespace-nowrap">
              Cari
            </button>
          </div>

          <div class="flex-1 overflow-x-auto overflow-y-auto">
            <table class="w-full min-w-[540px] text-left text-sm text-slate-600">
              <thead class="bg-slate-100 text-slate-600 uppercase font-bold text-[11px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-3">Barang</th>
                  <th class="px-4 py-3 text-center bg-blue-50">Gudang</th>
                  <th class="px-4 py-3 text-center">Swalayan</th>
                  <th class="px-4 py-3 text-center">Grosir</th>
                  <th class="px-4 py-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingBarang">
                  <td colspan="5" class="px-4 py-10 text-center text-slate-400">Memuat data barang gudang...</td>
                </tr>
                <tr v-else-if="errorMessage">
                  <td colspan="5" class="px-4 py-10 text-center text-red-500">{{ errorMessage }}</td>
                </tr>
                <tr v-else-if="daftarBarang.length === 0">
                  <td colspan="5" class="px-4 py-10 text-center text-slate-400">Tidak ada barang ditemukan.</td>
                </tr>
                <tr
                  v-else
                  v-for="item in daftarBarang"
                  :key="item.id_barang"
                  @click="pilihBarang(item)"
                  class="border-b border-slate-100 cursor-pointer transition-colors"
                  :class="barangTerpilih?.id_barang === item.id_barang ? 'bg-blue-50/80' : 'hover:bg-slate-50'"
                >
                  <td class="px-4 py-3">
                    <div class="font-semibold text-slate-800">{{ item.nama_barang }}</div>
                    <div class="text-[11px] text-slate-400">Barcode: {{ item.barcode || '-' }} · Min: {{ item.stok_minimal || 10 }}</div>
                  </td>
                  <td class="px-4 py-3 text-center font-bold text-blue-700 bg-blue-50/40">{{ item.stok_gudang || 0 }}</td>
                  <td class="px-4 py-3 text-center">
                    <span :class="(item.stok_swalayan || 0) <= (item.stok_minimal || 10) ? 'text-red-600 font-bold' : 'text-slate-700'">
                      {{ item.stok_swalayan || 0 }} {{ item.satuan_swalayan }}
                    </span>
                  </td>
                  <td class="px-4 py-3 text-center">
                    <span :class="(item.stok_grosir || 0) <= (item.stok_minimal || 10) ? 'text-red-600 font-bold' : 'text-slate-700'">
                      {{ item.stok_grosir || 0 }} {{ item.satuan_grosir }}
                    </span>
                  </td>
                  <td class="px-4 py-3 text-center">
                    <button
                      @click.stop="pilihBarang(item)"
                      class="px-3 py-1 rounded text-xs font-bold"
                      :class="barangTerpilih?.id_barang === item.id_barang ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-blue-100'"
                    >
                      Pilih
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <!-- Panel Konfirmasi Mutasi -->
        <div class="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-sm p-6 flex flex-col justify-between h-fit">
          <div>
            <h2 class="text-lg font-bold text-slate-800 border-b border-slate-100 pb-3 mb-4">Detail Mutasi Stok</h2>

            <div v-if="!barangTerpilih" class="py-12 text-center text-slate-400 text-sm border-2 border-dashed border-slate-200 rounded-lg">
              Pilih barang dari daftar sebelah kiri untuk memulai mutasi stok ke toko.
            </div>

            <div v-else class="flex flex-col gap-4">
              <div class="bg-blue-50 border border-blue-100 rounded-lg p-4">
                <p class="text-xs font-semibold text-blue-600 uppercase">Barang Terpilih</p>
                <p class="font-bold text-slate-800 text-base mt-0.5">{{ barangTerpilih.nama_barang }}</p>
                <p class="text-xs text-slate-500 mt-1">
                  Gudang Utama: <b class="text-blue-700">{{ barangTerpilih.stok_gudang || 0 }}</b> ·
                  Swalayan: <b>{{ barangTerpilih.stok_swalayan || 0 }}</b> ·
                  Grosir: <b>{{ barangTerpilih.stok_grosir || 0 }}</b>
                </p>
              </div>

              <div>
                <label class="block text-sm font-semibold text-slate-700 mb-2">Tujuan Mutasi</label>
                <div class="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    @click="formMutasi.tujuan = 'Swalayan'"
                    class="p-3 rounded-lg border text-sm font-bold text-center transition-all"
                    :class="formMutasi.tujuan === 'Swalayan' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-600 hover:bg-slate-50'"
                  >
                    Toko Swalayan
                  </button>
                  <button
                    type="button"
                    @click="formMutasi.tujuan = 'Grosir'"
                    class="p-3 rounded-lg border text-sm font-bold text-center transition-all"
                    :class="formMutasi.tujuan === 'Grosir' ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-slate-300 text-slate-600 hover:bg-slate-50'"
                  >
                    Toko Grosir
                  </button>
                </div>
              </div>

              <div>
                <div class="flex justify-between items-center mb-1">
                  <label class="block text-sm font-semibold text-slate-700">Jumlah Mutasi</label>
                  <button type="button" @click="isiSemuaGudang" class="text-xs text-blue-600 font-semibold hover:underline">
                    Ambil Semua ({{ barangTerpilih.stok_gudang || 0 }})
                  </button>
                </div>
                <input
                  type="number"
                  v-model.number="formMutasi.jumlah"
                  min="1"
                  :max="barangTerpilih.stok_gudang || 0"
                  class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600"
                >
              </div>

              <div>
                <label class="block text-sm font-semibold text-slate-700 mb-1">Catatan Mutasi (Opsional)</label>
                <textarea
                  v-model="formMutasi.catatan"
                  rows="2"
                  placeholder="Contoh: Pengisian rak display shift pagi"
                  class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600"
                ></textarea>
              </div>

              <div v-if="previewStok" class="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs flex flex-col gap-1.5">
                <div class="font-bold text-slate-700 uppercase">Simulasi Perubahan Stok</div>
                <div class="flex justify-between">
                  <span class="text-slate-600">Stok Gudang Utama:</span>
                  <span class="font-bold" :class="previewStok.gudangAkhir < 0 ? 'text-red-600' : 'text-slate-800'">
                    {{ previewStok.gudangAwal }} &rarr; {{ previewStok.gudangAkhir }}
                  </span>
                </div>
                <div class="flex justify-between">
                  <span class="text-slate-600">Stok {{ formMutasi.tujuan }}:</span>
                  <span class="font-bold text-green-700">
                    {{ previewStok.tujuanAwal }} &rarr; {{ previewStok.tujuanAkhir }} {{ previewStok.satuanTujuan }}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <button
            v-if="barangTerpilih"
            @click="prosesMutasi"
            :disabled="isSubmitting || !jumlahValid"
            class="mt-6 w-full py-2.5 px-4 rounded-lg font-bold text-sm text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {{ isSubmitting ? 'Memproses Mutasi...' : 'Konfirmasi & Terbitkan Bukti Mutasi' }}
          </button>
        </div>
      </div>

      <!-- TAB 2: RIWAYAT & BUKTI MUTASI -->
      <div v-else class="bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden h-full">
        <div class="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap gap-3 justify-between items-center">
          <div class="flex gap-3 items-center flex-wrap flex-1">
            <input
              type="text"
              v-model="searchRiwayat"
              @keyup.enter="fetchRiwayatMutasi"
              placeholder="Cari kode bukti / nama barang..."
              class="w-64 border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-blue-600"
            >
            <select v-model="filterTujuanRiwayat" @change="fetchRiwayatMutasi" class="border border-slate-300 px-3 py-2 rounded-md text-sm bg-white">
              <option value="">Semua Tujuan</option>
              <option value="Swalayan">Swalayan</option>
              <option value="Grosir">Grosir</option>
            </select>
            <button @click="fetchRiwayatMutasi" class="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-md text-sm">
              Filter
            </button>
          </div>
          <span class="text-xs text-slate-500">{{ daftarRiwayat.length }} bukti mutasi tercatat</span>
        </div>

        <div class="flex-1 overflow-x-auto overflow-y-auto">
          <table class="w-full min-w-[720px] text-left text-sm text-slate-600">
            <thead class="bg-slate-100 text-slate-600 uppercase font-bold text-[11px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
              <tr>
                <th class="px-5 py-3">Kode Bukti</th>
                <th class="px-5 py-3">Waktu</th>
                <th class="px-5 py-3">Barang</th>
                <th class="px-5 py-3 text-center">Tujuan</th>
                <th class="px-5 py-3 text-center">Jumlah</th>
                <th class="px-5 py-3">Perubahan Stok</th>
                <th class="px-5 py-3">Petugas</th>
                <th class="px-5 py-3 text-center">Bukti</th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="isLoadingRiwayat">
                <td colspan="8" class="px-5 py-10 text-center text-slate-400">Memuat riwayat mutasi...</td>
              </tr>
              <tr v-else-if="daftarRiwayat.length === 0">
                <td colspan="8" class="px-5 py-10 text-center text-slate-400">Belum ada riwayat bukti mutasi stok.</td>
              </tr>
              <tr v-else v-for="row in daftarRiwayat" :key="row.id_mutasi" class="border-b border-slate-100 hover:bg-slate-50">
                <td class="px-5 py-3 font-mono font-bold text-blue-700 text-xs">{{ row.kode_mutasi }}</td>
                <td class="px-5 py-3 text-xs">{{ formatDateTime(row.created_at) }}</td>
                <td class="px-5 py-3 font-semibold text-slate-800">{{ row.nama_barang }}</td>
                <td class="px-5 py-3 text-center">
                  <span class="px-2 py-0.5 rounded text-xs font-bold" :class="row.tujuan === 'Swalayan' ? 'bg-blue-100 text-blue-700' : 'bg-emerald-100 text-emerald-700'">
                    {{ row.tujuan }}
                  </span>
                </td>
                <td class="px-5 py-3 text-center font-bold text-slate-800">+{{ row.jumlah }}</td>
                <td class="px-5 py-3 text-xs">
                  <div>Gudang: {{ row.stok_gudang_sebelum }} &rarr; {{ row.stok_gudang_sesudah }}</div>
                  <div class="text-green-700 font-semibold">{{ row.tujuan }}: {{ row.stok_tujuan_sebelum }} &rarr; {{ row.stok_tujuan_sesudah }}</div>
                </td>
                <td class="px-5 py-3 text-xs">{{ row.nama_petugas }}</td>
                <td class="px-5 py-3 text-center">
                  <button @click="bukaBukti(row)" class="text-xs font-bold text-blue-600 hover:underline">
                    Lihat / Cetak
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- MODAL BUKTI MUTASI STOK -->
    <div
      v-if="isBuktiModalOpen && buktiMutasiAktif"
      class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 overflow-y-auto print:static print:block print:bg-white print:p-0 print:backdrop-blur-none"
    >
      <div class="bg-white w-full max-w-lg rounded-xl shadow-xl overflow-hidden my-auto max-h-[90vh] flex flex-col print:shadow-none print:max-w-full print:max-h-none print:overflow-visible print:rounded-none">
        <!-- Header Aksi Modal (Tersembunyi saat print) -->
        <div class="px-6 py-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center print:hidden">
          <h3 class="font-bold text-base text-slate-800">Pratinjau Bukti Mutasi Stok</h3>
          <button
            type="button"
            aria-label="Tutup modal bukti mutasi"
            @click="isBuktiModalOpen = false"
            class="text-slate-400 hover:text-slate-600"
          >✕</button>
        </div>

        <!-- Area Dokumen Cetak Resmi (#printable-report) -->
        <div id="printable-report" class="p-6 flex flex-col gap-4 text-sm overflow-y-auto bg-white">
          <!-- Kop Resmi Koperasi Tribuana IV -->
          <div class="text-center border-b-2 border-slate-800 pb-3">
            <h2 class="text-base font-black tracking-wide text-slate-900">{{ KOP_RESMI.instansi }}</h2>
            <p class="text-[11px] font-bold tracking-wider text-slate-700 mt-0.5">{{ KOP_RESMI.subInstansi }}</p>
            <p class="text-[10px] text-slate-600 mt-0.5">{{ KOP_RESMI.alamat }}</p>
          </div>

          <div class="text-center">
            <h3 class="font-bold text-base text-slate-900 uppercase">Bukti Mutasi Stok Gudang</h3>
            <p class="text-xs font-mono text-blue-700 font-bold mt-0.5">{{ buktiMutasiAktif.kode_mutasi }}</p>
          </div>

          <div class="grid grid-cols-2 gap-3 bg-slate-50 p-4 rounded-lg border border-slate-200">
            <div><span class="text-xs text-slate-500 block">Waktu Mutasi</span><b>{{ formatDateTime(buktiMutasiAktif.created_at) }}</b></div>
            <div><span class="text-xs text-slate-500 block">Petugas</span><b>{{ buktiMutasiAktif.nama_petugas }}</b></div>
            <div><span class="text-xs text-slate-500 block">Nama Barang</span><b>{{ buktiMutasiAktif.nama_barang }}</b></div>
            <div><span class="text-xs text-slate-500 block">Tujuan</span><b>Toko {{ buktiMutasiAktif.tujuan }}</b></div>
          </div>

          <div class="border border-slate-200 rounded-lg overflow-hidden">
            <table class="w-full text-xs text-slate-700">
              <thead class="bg-slate-100 font-bold uppercase">
                <tr>
                  <th class="px-4 py-2 text-left">Lokasi Stok</th>
                  <th class="px-4 py-2 text-center">Sebelum</th>
                  <th class="px-4 py-2 text-center">Mutasi</th>
                  <th class="px-4 py-2 text-center">Sesudah</th>
                </tr>
              </thead>
              <tbody>
                <tr class="border-t border-slate-100">
                  <td class="px-4 py-2 font-semibold">Gudang Utama</td>
                  <td class="px-4 py-2 text-center">{{ buktiMutasiAktif.stok_gudang_sebelum }}</td>
                  <td class="px-4 py-2 text-center text-red-600 font-bold">-{{ buktiMutasiAktif.jumlah }}</td>
                  <td class="px-4 py-2 text-center font-bold">{{ buktiMutasiAktif.stok_gudang_sesudah }}</td>
                </tr>
                <tr class="border-t border-slate-100">
                  <td class="px-4 py-2 font-semibold">Rak {{ buktiMutasiAktif.tujuan }}</td>
                  <td class="px-4 py-2 text-center">{{ buktiMutasiAktif.stok_tujuan_sebelum }}</td>
                  <td class="px-4 py-2 text-center text-green-600 font-bold">+{{ buktiMutasiAktif.jumlah }}</td>
                  <td class="px-4 py-2 text-center font-bold">{{ buktiMutasiAktif.stok_tujuan_sesudah }}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-if="buktiMutasiAktif.catatan" class="text-xs bg-blue-50 border border-blue-100 p-3 rounded text-slate-700">
            <b>Catatan:</b> {{ buktiMutasiAktif.catatan }}
          </div>

          <!-- Blok Tanda Tangan (Hanya tampil saat cetak) -->
          <div class="hidden print:grid grid-cols-2 gap-8 mt-6 pt-4 text-xs text-center text-slate-800">
            <div>
              <p class="font-bold">Petugas Gudang</p>
              <div class="h-14"></div>
              <p class="font-semibold border-t border-slate-400 inline-block px-6 pt-1">{{ buktiMutasiAktif.nama_petugas }}</p>
            </div>
            <div>
              <p class="font-bold">Penerima Toko</p>
              <div class="h-14"></div>
              <p class="font-semibold border-t border-slate-400 inline-block px-6 pt-1">Toko {{ buktiMutasiAktif.tujuan }}</p>
            </div>
          </div>
        </div>

        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-3 print:hidden">
          <button @click="isBuktiModalOpen = false" class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md">Tutup</button>
          <button @click="cetakBukti" class="px-4 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-md">Cetak Bukti</button>
        </div>
      </div>
    </div>

    <!-- MODAL NOTIFIKASI -->
    <div v-if="isNotifModalOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4 print:hidden">
      <div class="bg-white w-full max-w-sm rounded-xl shadow-xl p-6 text-center">
        <h3 class="font-bold text-lg text-slate-800 mb-2">{{ notifTitle }}</h3>
        <p class="text-sm text-slate-500 mb-4">{{ notifMessage }}</p>
        <button @click="isNotifModalOpen = false" class="px-6 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-md w-full">Tutup</button>
      </div>
    </div>
  </main>
</template>
