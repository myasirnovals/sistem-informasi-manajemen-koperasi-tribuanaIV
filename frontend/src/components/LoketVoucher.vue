<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../services/api';
import {
  LOKET_BULAN_NAMES,
  getClaimableMonths,
  calculateSelectedVoucherTotal,
  buildKlaimVoucherPayload,
} from '../utils/loketVoucher';

const currentYear = new Date().getFullYear();
const yearOptions = Array.from(
  new Set([2024, 2025, 2026, 2027, currentYear - 1, currentYear, currentYear + 1])
).sort((a, b) => a - b);

const selectedTahun = ref(currentYear);
const searchQuery = ref('');

// Daftar Anggota Loket
const daftarLoket = ref([]);
const nominalPerBulan = ref(100000);
const maksimalTahunan = ref(1200000);
const isLoadingList = ref(false);
const listError = ref('');

// Detail Anggota Terpilih (12 Bulan)
const selectedNrp = ref('');
const detailLoket = ref(null);
const isLoadingDetail = ref(false);
const detailError = ref('');

// Multi-bulan klaim state
const selectedMonths = ref([]);
const keteranganKlaim = ref('');
const isConfirmModalOpen = ref(false);
const isSubmittingKlaim = ref(false);

// Modal Bukti / Notifikasi
const isNotifModalOpen = ref(false);
const notifTitle = ref('Pemberitahuan');
const notifMessage = ref('');
const lastClaimReceipt = ref(null);

const tampilkanNotif = (title, message, receipt = null) => {
  notifTitle.value = title;
  notifMessage.value = message;
  lastClaimReceipt.value = receipt;
  isNotifModalOpen.value = true;
};

const tutupNotif = () => {
  isNotifModalOpen.value = false;
  lastClaimReceipt.value = null;
};

const formatRupiah = (angka) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(Number(angka || 0));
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

const fetchDaftarLoket = async () => {
  isLoadingList.value = true;
  listError.value = '';
  try {
    const params = new URLSearchParams({ tahun: String(selectedTahun.value) });
    if (searchQuery.value.trim()) params.set('search', searchQuery.value.trim());

    const res = await api.get(`/voucher/loket?${params.toString()}`);
    nominalPerBulan.value = Number(res.data?.nominal_per_bulan || 100000);
    maksimalTahunan.value = Number(res.data?.maksimal_tahunan || 1200000);
    daftarLoket.value = Array.isArray(res.data?.data) ? res.data.data : [];

    if (selectedNrp.value) {
      await fetchDetailAnggota(selectedNrp.value);
    }
  } catch (error) {
    console.error('Error fetching daftar loket voucher:', error);
    listError.value = error.response?.data?.message || 'Gagal memuat daftar anggota loket voucher.';
  } finally {
    isLoadingList.value = false;
  }
};

const fetchDetailAnggota = async (nrp) => {
  if (!nrp) return;
  selectedNrp.value = nrp;
  isLoadingDetail.value = true;
  detailError.value = '';
  selectedMonths.value = [];
  keteranganKlaim.value = '';
  try {
    const res = await api.get(`/voucher/loket/${encodeURIComponent(nrp)}?tahun=${selectedTahun.value}`);
    detailLoket.value = res.data;
    nominalPerBulan.value = Number(res.data?.nominal_per_bulan || nominalPerBulan.value);
    maksimalTahunan.value = Number(res.data?.maksimal_tahunan || maksimalTahunan.value);
  } catch (error) {
    console.error('Error fetching detail loket anggota:', error);
    detailError.value = error.response?.data?.message || 'Gagal memuat rincian voucher 12 bulan anggota.';
    detailLoket.value = null;
  } finally {
    isLoadingDetail.value = false;
  }
};

const claimableMonths = computed(() => getClaimableMonths(detailLoket.value?.daftar_bulan || []));

const totalNominalDipilih = computed(() =>
  calculateSelectedVoucherTotal(selectedMonths.value, nominalPerBulan.value)
);

const namaBulanDipilih = computed(() =>
  [...selectedMonths.value]
    .sort((a, b) => a - b)
    .map((b) => LOKET_BULAN_NAMES[b - 1] || `Bulan ${b}`)
);

const toggleBulan = (item) => {
  if (!item || item.status === 'Sudah Diambil') return;
  const bulan = Number(item.bulan);
  if (selectedMonths.value.includes(bulan)) {
    selectedMonths.value = selectedMonths.value.filter((b) => b !== bulan);
  } else {
    selectedMonths.value = [...selectedMonths.value, bulan].sort((a, b) => a - b);
  }
};

const pilihSemuaTersimpan = () => {
  selectedMonths.value = [...claimableMonths.value];
};

const resetPilihanBulan = () => {
  selectedMonths.value = [];
};

const bukaModalKonfirmasiKlaim = () => {
  const check = buildKlaimVoucherPayload({
    nrp: selectedNrp.value,
    tahun: selectedTahun.value,
    bulanList: selectedMonths.value,
    keterangan: keteranganKlaim.value,
  });
  if (!check.valid) {
    tampilkanNotif('Perhatian', check.message);
    return;
  }
  isConfirmModalOpen.value = true;
};

const eksekusiKlaimVoucher = async () => {
  const check = buildKlaimVoucherPayload({
    nrp: selectedNrp.value,
    tahun: selectedTahun.value,
    bulanList: selectedMonths.value,
    keterangan: keteranganKlaim.value,
  });
  if (!check.valid) {
    isConfirmModalOpen.value = false;
    tampilkanNotif('Perhatian', check.message);
    return;
  }

  isSubmittingKlaim.value = true;
  try {
    const res = await api.post('/voucher/loket/klaim', check.payload);
    isConfirmModalOpen.value = false;
    const receipt = res.data?.data || null;
    tampilkanNotif(
      'Klaim Voucher Berhasil',
      res.data?.message || 'Pengambilan voucher fisik berhasil dicatat.',
      receipt
    );
    await fetchDaftarLoket();
  } catch (error) {
    console.error('Error klaim voucher bulanan:', error);
    isConfirmModalOpen.value = false;
    tampilkanNotif('Klaim Gagal', error.response?.data?.message || 'Gagal mencatat klaim voucher bulanan.');
  } finally {
    isSubmittingKlaim.value = false;
  }
};

const onChangeTahun = () => {
  fetchDaftarLoket();
};

onMounted(() => {
  fetchDaftarLoket();
});
</script>

<template>
  <main class="flex-1 flex flex-col h-full overflow-hidden bg-white w-full">
    <!-- Header -->
    <header class="px-4 sm:px-8 py-4 sm:py-6 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 flex-shrink-0 bg-white">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold text-slate-800">Loket Pengambilan Voucher</h1>
        <p class="text-xs sm:text-sm text-slate-500 mt-1">
          Monitoring jatah 12 bulan (Januari–Desember) &amp; pencatatan penyerahan akumulasi voucher fisik anggota.
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <label for="loket-tahun-select" class="text-xs font-semibold text-slate-600">Tahun:</label>
        <select
          id="loket-tahun-select"
          v-model.number="selectedTahun"
          @change="onChangeTahun"
          class="border border-slate-300 px-3 py-2 rounded-md text-sm font-semibold text-slate-800 bg-white focus:outline-none focus:border-blue-600"
        >
          <option v-for="thn in yearOptions" :key="thn" :value="thn">{{ thn }}</option>
        </select>
        <button
          type="button"
          @click="fetchDaftarLoket"
          class="bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3.5 py-2 rounded-md text-sm whitespace-nowrap transition-colors"
        >
          Segarkan
        </button>
      </div>
    </header>

    <!-- Info Kebijakan Voucher (US-18) -->
    <div class="px-4 sm:px-8 py-2.5 bg-indigo-50 border-b border-indigo-100 text-xs text-indigo-800 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
      <span>
        <strong>Ketentuan Voucher:</strong> Jatah {{ formatRupiah(nominalPerBulan) }}/bulan (akumulasi hingga {{ formatRupiah(maksimalTahunan) }}/tahun), berlaku untuk <strong>seluruh barang di unit Kasir Swalayan</strong>, tidak dapat diuangkan tunai, dan tidak berlaku di Kasir Grosir.
      </span>
    </div>

    <!-- Konten Utama -->
    <div class="flex-1 overflow-auto bg-slate-50 p-4 sm:p-6 lg:p-8">
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <!-- Panel Kiri: Pencarian & Daftar Anggota -->
        <section class="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden max-h-[760px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex flex-col gap-2">
            <div class="flex justify-between items-center">
              <h2 class="font-bold text-sm text-slate-800">Pilih Anggota ({{ daftarLoket.length }})</h2>
              <span class="text-[11px] text-slate-500">Tahun {{ selectedTahun }}</span>
            </div>
            <div class="flex gap-2">
              <input
                type="text"
                v-model="searchQuery"
                @keyup.enter="fetchDaftarLoket"
                placeholder="Cari NRP atau Nama anggota..."
                class="flex-1 min-w-0 border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-blue-600"
              >
              <button
                type="button"
                @click="fetchDaftarLoket"
                class="bg-slate-800 hover:bg-slate-900 text-white font-semibold px-3 py-2 rounded-md text-xs whitespace-nowrap"
              >
                Cari
              </button>
            </div>
          </div>

          <div class="flex-1 overflow-auto">
            <div v-if="isLoadingList" class="p-8 text-center text-sm text-slate-400">
              Memuat daftar anggota...
            </div>
            <div v-else-if="listError" class="p-6 text-center text-sm text-red-600">
              {{ listError }}
            </div>
            <div v-else-if="daftarLoket.length === 0" class="p-8 text-center text-sm text-slate-400">
              Tidak ada anggota aktif yang cocok.
            </div>
            <ul v-else class="divide-y divide-slate-100">
              <li
                v-for="row in daftarLoket"
                :key="row.nrp"
                @click="fetchDetailAnggota(row.nrp)"
                class="p-3.5 cursor-pointer transition-colors"
                :class="selectedNrp === row.nrp ? 'bg-blue-50 border-l-4 border-blue-600' : 'hover:bg-slate-50'"
              >
                <div class="flex justify-between items-start gap-2">
                  <div class="min-w-0">
                    <p class="font-bold text-sm text-slate-800 truncate">{{ row.nama }}</p>
                    <p class="text-xs text-slate-500">NRP: {{ row.nrp }} · {{ row.pangkat }} ({{ row.jenis_anggota }})</p>
                  </div>
                  <span
                    class="px-2 py-0.5 rounded text-[11px] font-bold whitespace-nowrap"
                    :class="row.jumlah_bulan_tersimpan > 0 ? 'bg-indigo-100 text-indigo-700' : 'bg-emerald-100 text-emerald-700'"
                  >
                    {{ row.jumlah_bulan_diambil }}/12 Diambil
                  </span>
                </div>
                <div class="mt-2 flex flex-wrap justify-between items-center gap-2 text-[11px]">
                  <span class="text-slate-600">
                    Tersimpan: <strong class="text-indigo-700">{{ formatRupiah(row.total_akumulasi_tersimpan) }}</strong>
                  </span>
                  <span class="text-slate-500">
                    Saldo Sistem: <strong class="text-slate-700">{{ formatRupiah(row.saldo_voucher) }}</strong>
                  </span>
                </div>
              </li>
            </ul>
          </div>
        </section>

        <!-- Panel Kanan: Detail 12 Bulan & Klaim Multi-Bulan -->
        <section class="lg:col-span-7 flex flex-col gap-5">
          <div v-if="!selectedNrp" class="bg-white border border-slate-200 rounded-xl shadow-sm p-10 text-center">
            <div class="w-14 h-14 mx-auto rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-7 w-7" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 5v2m0 4v2m0 4v2M5 5a2 2 0 00-2 2v3a2 2 0 110 4v3a2 2 0 002 2h14a2 2 0 002-2v-3a2 2 0 110-4V7a2 2 0 00-2-2H5z" />
              </svg>
            </div>
            <h2 class="text-base font-bold text-slate-800">Pilih Anggota di Sebelah Kiri</h2>
            <p class="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Klik salah satu anggota untuk melihat rincian status voucher 12 bulan (Januari–Desember) serta melakukan penyerahan akumulasi voucher fisik multi-bulan.
            </p>
          </div>

          <div v-else-if="isLoadingDetail" class="bg-white border border-slate-200 rounded-xl shadow-sm p-10 text-center text-sm text-slate-400">
            Memuat status 12 bulan anggota...
          </div>

          <div v-else-if="detailError" class="bg-red-50 border border-red-200 rounded-xl p-6 text-sm text-red-700">
            {{ detailError }}
          </div>

          <template v-else-if="detailLoket">
            <!-- Header Info Anggota & Ringkasan -->
            <div class="bg-white border border-slate-200 rounded-xl shadow-sm p-5 flex flex-col gap-4">
              <div class="flex flex-wrap justify-between items-start gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 class="text-lg font-bold text-slate-800">{{ detailLoket.anggota.nama }}</h2>
                  <p class="text-xs text-slate-500">
                    NRP: <strong>{{ detailLoket.anggota.nrp }}</strong> · {{ detailLoket.anggota.pangkat }} · {{ detailLoket.anggota.jenis_anggota }}
                  </p>
                </div>
                <span class="px-3 py-1 rounded-full bg-blue-50 text-blue-700 text-xs font-bold">
                  Periode Tahun {{ detailLoket.tahun }}
                </span>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div class="bg-emerald-50 border border-emerald-100 rounded-lg p-3">
                  <p class="text-[10px] font-bold uppercase text-emerald-700">Sudah Diambil</p>
                  <p class="text-lg font-black text-emerald-800 mt-0.5">{{ detailLoket.ringkasan.jumlah_bulan_diambil }} / 12 Bln</p>
                  <p class="text-[11px] text-emerald-700">{{ formatRupiah(detailLoket.ringkasan.total_nominal_diambil) }}</p>
                </div>
                <div class="bg-indigo-50 border border-indigo-100 rounded-lg p-3">
                  <p class="text-[10px] font-bold uppercase text-indigo-700">Tersimpan</p>
                  <p class="text-lg font-black text-indigo-800 mt-0.5">{{ detailLoket.ringkasan.jumlah_bulan_tersimpan }} Bln</p>
                  <p class="text-[11px] text-indigo-700">{{ formatRupiah(detailLoket.ringkasan.total_akumulasi_tersimpan) }}</p>
                </div>
                <div class="bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <p class="text-[10px] font-bold uppercase text-slate-500">Plafon Tahunan</p>
                  <p class="text-base font-black text-slate-800 mt-0.5">{{ formatRupiah(detailLoket.maksimal_tahunan) }}</p>
                  <p class="text-[11px] text-slate-500">{{ formatRupiah(detailLoket.nominal_per_bulan) }}/bulan</p>
                </div>
                <div class="bg-blue-50 border border-blue-100 rounded-lg p-3">
                  <p class="text-[10px] font-bold uppercase text-blue-700">Saldo Belanja POS</p>
                  <p class="text-base font-black text-blue-800 mt-0.5">{{ formatRupiah(detailLoket.ringkasan.saldo_voucher_sistem) }}</p>
                  <p class="text-[11px] text-blue-600">Khusus Kasir Swalayan</p>
                </div>
              </div>
            </div>

            <!-- Grid Status 12 Bulan (Januari - Desember) & Form Klaim Multi-Bulan -->
            <div class="bg-white border border-slate-200 rounded-xl shadow-sm p-5 flex flex-col gap-4">
              <div class="flex flex-wrap justify-between items-center gap-2">
                <div>
                  <h3 class="font-bold text-sm text-slate-800">Status Jatah Voucher 12 Bulan ({{ detailLoket.tahun }})</h3>
                  <p class="text-xs text-slate-500">Centang satu atau beberapa bulan berstatus "Tersimpan" untuk menyerahkan voucher fisik sekaligus.</p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <button
                    type="button"
                    @click="pilihSemuaTersimpan"
                    :disabled="claimableMonths.length === 0"
                    class="px-3 py-1.5 text-xs font-semibold border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-md disabled:opacity-40 whitespace-nowrap"
                  >
                    Pilih Semua Tersimpan ({{ claimableMonths.length }})
                  </button>
                  <button
                    type="button"
                    @click="resetPilihanBulan"
                    :disabled="selectedMonths.length === 0"
                    class="px-3 py-1.5 text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 rounded-md disabled:opacity-40 whitespace-nowrap"
                  >
                    Reset Pilihan
                  </button>
                </div>
              </div>

              <div class="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
                <button
                  v-for="item in detailLoket.daftar_bulan"
                  :key="item.bulan"
                  type="button"
                  @click="toggleBulan(item)"
                  :disabled="item.status === 'Sudah Diambil'"
                  class="text-left p-3 rounded-lg border transition-all flex flex-col justify-between gap-1.5"
                  :class="
                    item.status === 'Sudah Diambil'
                      ? 'bg-emerald-50/70 border-emerald-200 cursor-default'
                      : selectedMonths.includes(item.bulan)
                        ? 'bg-indigo-600 text-white border-indigo-700 shadow-sm ring-2 ring-indigo-300'
                        : 'bg-white border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/40 cursor-pointer'
                  "
                >
                  <div class="flex justify-between items-center gap-1">
                    <span class="font-bold text-xs">{{ item.nama_bulan }}</span>
                    <span
                      class="px-1.5 py-0.5 rounded text-[10px] font-bold"
                      :class="
                        item.status === 'Sudah Diambil'
                          ? 'bg-emerald-200 text-emerald-800'
                          : selectedMonths.includes(item.bulan)
                            ? 'bg-white/20 text-white'
                            : 'bg-indigo-100 text-indigo-700'
                      "
                    >
                      {{ item.status === 'Sudah Diambil' ? 'Diambil' : (selectedMonths.includes(item.bulan) ? 'Dipilih' : 'Tersimpan') }}
                    </span>
                  </div>
                  <div
                    class="text-xs font-black"
                    :class="selectedMonths.includes(item.bulan) ? 'text-white' : 'text-slate-700'"
                  >
                    {{ formatRupiah(item.nominal) }}
                  </div>
                  <div
                    v-if="item.status === 'Sudah Diambil'"
                    class="text-[10px] text-emerald-700 truncate"
                    :title="item.kode_klaim"
                  >
                    {{ item.kode_klaim }}
                  </div>
                  <div
                    v-else
                    class="text-[10px]"
                    :class="selectedMonths.includes(item.bulan) ? 'text-indigo-100' : 'text-slate-400'"
                  >
                    Klik untuk {{ selectedMonths.includes(item.bulan) ? 'batal pilih' : 'pilih klaim' }}
                  </div>
                </button>
              </div>

              <!-- Bar Aksi Penyerahan Voucher -->
              <div class="pt-3 border-t border-slate-200 flex flex-col gap-3">
                <div>
                  <label for="loket-keterangan" class="block text-xs font-semibold text-slate-600 mb-1">
                    Catatan / Keterangan Penyerahan (Opsional)
                  </label>
                  <input
                    id="loket-keterangan"
                    type="text"
                    v-model="keteranganKlaim"
                    placeholder="Contoh: Diambil langsung setelah selesai dinas luar"
                    class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600"
                  >
                </div>
                <div class="flex flex-wrap justify-between items-center gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <div class="text-xs">
                    <p class="text-slate-500">
                      Bulan dipilih: <strong class="text-slate-800">{{ selectedMonths.length }} bulan</strong>
                      <span v-if="namaBulanDipilih.length > 0" class="text-indigo-700 font-semibold">
                        ({{ namaBulanDipilih.join(', ') }})
                      </span>
                    </p>
                    <p class="text-sm font-black text-indigo-700 mt-0.5">
                      Total Penyerahan: {{ formatRupiah(totalNominalDipilih) }}
                    </p>
                  </div>
                  <button
                    type="button"
                    @click="bukaModalKonfirmasiKlaim"
                    :disabled="selectedMonths.length === 0 || isSubmittingKlaim"
                    class="bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-bold px-4 py-2.5 rounded-md text-sm shadow-sm transition-colors whitespace-nowrap"
                  >
                    Konfirmasi Penyerahan Voucher
                  </button>
                </div>
              </div>
            </div>

            <!-- Tabel Riwayat Pengambilan Voucher Anggota -->
            <div class="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
              <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
                <h3 class="font-bold text-sm text-slate-800">Riwayat Pengambilan Voucher ({{ detailLoket.tahun }})</h3>
                <span class="text-xs text-slate-500">{{ detailLoket.riwayat_klaim.length }} catatan</span>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-left text-xs text-slate-600">
                  <thead class="bg-slate-100 text-slate-700 uppercase font-bold text-[10px] border-b border-slate-200">
                    <tr>
                      <th class="px-4 py-2.5">Kode Klaim</th>
                      <th class="px-4 py-2.5">Bulan</th>
                      <th class="px-4 py-2.5 text-right">Nominal</th>
                      <th class="px-4 py-2.5">Waktu Klaim</th>
                      <th class="px-4 py-2.5">Petugas</th>
                      <th class="px-4 py-2.5">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="detailLoket.riwayat_klaim.length === 0">
                      <td colspan="6" class="px-4 py-8 text-center text-slate-400">
                        Belum ada pengambilan voucher fisik tercatat pada tahun {{ detailLoket.tahun }}.
                      </td>
                    </tr>
                    <tr v-else v-for="log in detailLoket.riwayat_klaim" :key="log.id_klaim" class="border-b border-slate-100 hover:bg-slate-50">
                      <td class="px-4 py-2.5 font-mono font-bold text-indigo-700 whitespace-nowrap">{{ log.kode_klaim }}</td>
                      <td class="px-4 py-2.5 font-semibold text-slate-800 whitespace-nowrap">{{ log.nama_bulan }} {{ log.tahun }}</td>
                      <td class="px-4 py-2.5 text-right font-bold text-slate-800 whitespace-nowrap">{{ formatRupiah(log.nominal) }}</td>
                      <td class="px-4 py-2.5 whitespace-nowrap">{{ formatDateTime(log.waktu_klaim) }}</td>
                      <td class="px-4 py-2.5 whitespace-nowrap">{{ log.nama_petugas }}</td>
                      <td class="px-4 py-2.5">{{ log.keterangan || '-' }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>
        </section>
      </div>
    </div>

    <!-- MODAL KONFIRMASI PENYERAHAN VOUCHER -->
    <div v-if="isConfirmModalOpen && detailLoket" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-md rounded-xl shadow-xl overflow-hidden flex flex-col">
        <div class="px-6 py-4 border-b border-slate-200 bg-indigo-50 flex justify-between items-center">
          <h3 class="font-bold text-base text-indigo-900">Konfirmasi Penyerahan Voucher Fisik</h3>
          <button type="button" @click="isConfirmModalOpen = false" class="text-indigo-400 hover:text-indigo-600">✕</button>
        </div>
        <div class="p-6 space-y-3 text-sm text-slate-700">
          <p>Pastikan kartu/kertas voucher fisik sudah diserahkan kepada anggota berikut:</p>
          <div class="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs space-y-1.5">
            <div class="flex justify-between"><span class="text-slate-500">Anggota:</span><strong>{{ detailLoket.anggota.nama }}</strong></div>
            <div class="flex justify-between"><span class="text-slate-500">NRP:</span><strong>{{ detailLoket.anggota.nrp }}</strong></div>
            <div class="flex justify-between"><span class="text-slate-500">Bulan Diklaim ({{ selectedMonths.length }}):</span><strong class="text-right text-indigo-700">{{ namaBulanDipilih.join(', ') }}</strong></div>
            <div class="flex justify-between border-t border-slate-200 pt-1.5"><span class="text-slate-600 font-semibold">Total Nominal:</span><strong class="text-sm text-indigo-800">{{ formatRupiah(totalNominalDipilih) }}</strong></div>
          </div>
          <p v-if="keteranganKlaim.trim()" class="text-xs text-slate-600">
            <strong>Keterangan:</strong> {{ keteranganKlaim.trim() }}
          </p>
        </div>
        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button type="button" @click="isConfirmModalOpen = false" :disabled="isSubmittingKlaim" class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md">
            Batal
          </button>
          <button type="button" @click="eksekusiKlaimVoucher" :disabled="isSubmittingKlaim" class="px-4 py-2 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-md disabled:opacity-50">
            {{ isSubmittingKlaim ? 'Menyimpan...' : 'Ya, Catat Pengambilan' }}
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL NOTIFIKASI / BUKTI KLAIM -->
    <div v-if="isNotifModalOpen" class="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-md rounded-xl shadow-xl p-6 text-center space-y-3">
        <h3 class="font-bold text-lg text-slate-800">{{ notifTitle }}</h3>
        <p class="text-sm text-slate-600">{{ notifMessage }}</p>
        <div v-if="lastClaimReceipt" class="bg-emerald-50 border border-emerald-200 rounded-lg p-3.5 text-xs text-left space-y-1">
          <div class="flex justify-between"><span class="text-emerald-700">Kode Klaim:</span><strong class="font-mono text-emerald-900">{{ lastClaimReceipt.kode_klaim }}</strong></div>
          <div class="flex justify-between"><span class="text-emerald-700">Bulan:</span><strong>{{ (lastClaimReceipt.nama_bulan_list || []).join(', ') }}</strong></div>
          <div class="flex justify-between"><span class="text-emerald-700">Total Nominal:</span><strong class="text-emerald-900">{{ formatRupiah(lastClaimReceipt.total_nominal) }}</strong></div>
        </div>
        <button type="button" @click="tutupNotif" class="px-6 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-md w-full">
          Tutup
        </button>
      </div>
    </div>
  </main>
</template>
