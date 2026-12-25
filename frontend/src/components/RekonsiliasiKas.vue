<script setup>
import { ref, computed, onMounted } from 'vue';
import api from '../services/api';
import { useAuthStore } from '../stores/auth';

const props = defineProps({
  embedded: {
    type: Boolean,
    default: false
  }
});

const authStore = useAuthStore();
const user = computed(() => authStore.user);
const userRole = computed(() => String(user.value?.nama_role || '').trim());

const isCashier = computed(() => userRole.value.toLowerCase().includes('kasir'));
const canVerify = computed(() => ['Admin Sistem', 'Admin Penjualan', 'Supervisor', 'Pimpinan'].includes(userRole.value));
const canFilterKasir = computed(() => userRole.value === 'Admin Sistem');

const pad2 = (n) => String(n).padStart(2, '0');
const getTodayLocalIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
};

const formatRupiah = (angka) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0
  }).format(angka || 0);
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

// Filter & Summary State
const tanggalFilter = ref(getTodayLocalIso());
const modalAwalFilter = ref(0);
const selectedKasirId = ref('');
const daftarKasir = ref([]);
const isLoading = ref(false);
const errorMessage = ref('');

const ringkasanKas = ref({
  total_omzet: 0,
  total_transaksi_tunai: 0,
  total_tunai_bruto: 0,
  total_voucher: 0,
  total_non_tunai: 0,
  total_swalayan: 0,
  total_grosir: 0,
  jumlah_transaksi: 0,
  modal_awal: 0,
  uang_seharusnya_di_laci: 0
});
const riwayatRekonsiliasi = ref([]);

// Form Submit Rekonsiliasi
const formRekon = ref({
  shift: 'Pagi',
  uang_fisik: '',
  catatan: ''
});
const isSubmitting = ref(false);

// Modal Verifikasi Bendahara/Admin
const isVerifikasiModalOpen = ref(false);
const selectedRekon = ref(null);
const catatanVerifikasi = ref('');
const isVerifying = ref(false);

// Modal Notifikasi
const isNotifModalOpen = ref(false);
const notifTitle = ref('Pemberitahuan');
const notifMessage = ref('');
const tampilkanNotif = (title, message) => {
  notifTitle.value = title;
  notifMessage.value = message;
  isNotifModalOpen.value = true;
};

const fetchKasirOptions = async () => {
  if (!canFilterKasir.value) return;
  try {
    const res = await api.get('/users');
    const allUsers = Array.isArray(res.data) ? res.data : (res.data?.data || []);
    daftarKasir.value = allUsers.filter((u) => String(u.nama_role || '').toLowerCase().includes('kasir'));
  } catch {
    daftarKasir.value = [];
  }
};

const fetchRekonsiliasi = async () => {
  try {
    isLoading.value = true;
    errorMessage.value = '';
    const params = new URLSearchParams({
      tanggal: tanggalFilter.value,
      modal_awal: String(Math.max(0, Number(modalAwalFilter.value) || 0))
    });
    if (!isCashier.value && selectedKasirId.value) {
      params.set('id_kasir', selectedKasirId.value);
    }

    const res = await api.get(`/laporan/rekonsiliasi-kas?${params.toString()}`);
    if (res.data?.ringkasan_kas) {
      ringkasanKas.value = res.data.ringkasan_kas;
    }
    riwayatRekonsiliasi.value = res.data?.riwayat_rekonsiliasi || [];
  } catch (err) {
    console.error('Error fetching rekonsiliasi kas:', err);
    errorMessage.value = err.response?.data?.message || 'Gagal memuat data rekonsiliasi kas.';
  } finally {
    isLoading.value = false;
  }
};

const hasUangFisikInput = computed(() => {
  return formRekon.value.uang_fisik !== '' && formRekon.value.uang_fisik !== null && !Number.isNaN(Number(formRekon.value.uang_fisik));
});

const previewSelisih = computed(() => {
  if (!hasUangFisikInput.value) return null;
  const fisik = Number(formRekon.value.uang_fisik);
  const sistem = Number(ringkasanKas.value.uang_seharusnya_di_laci || 0);
  const selisih = Number((fisik - sistem).toFixed(2));
  const status = selisih === 0 ? 'Sesuai' : (selisih > 0 ? 'Lebih' : 'Kurang');
  return { selisih, status };
});

const submitRekonsiliasi = async () => {
  if (!hasUangFisikInput.value) {
    return tampilkanNotif('Validasi', 'Nominal uang fisik di laci wajib diisi.');
  }
  const fisikNum = Number(formRekon.value.uang_fisik);
  const modalNum = Number(modalAwalFilter.value || 0);
  if (fisikNum < 0 || modalNum < 0) {
    return tampilkanNotif('Validasi', 'Nominal uang fisik dan modal awal tidak boleh negatif.');
  }

  try {
    isSubmitting.value = true;
    const payload = {
      tanggal: tanggalFilter.value,
      shift: formRekon.value.shift,
      modal_awal: modalNum,
      uang_fisik: fisikNum,
      catatan: formRekon.value.catatan
    };
    if (!isCashier.value && selectedKasirId.value) {
      payload.id_kasir = Number(selectedKasirId.value);
    }

    const res = await api.post('/laporan/rekonsiliasi-kas', payload);
    const created = res.data?.data;
    tampilkanNotif(
      'Rekonsiliasi Tersimpan',
      created
        ? `Status kas: ${created.status} (Selisih: ${formatRupiah(created.selisih)}). Menunggu verifikasi bendahara.`
        : 'Rekonsiliasi kas harian berhasil disimpan.'
    );
    formRekon.value.uang_fisik = '';
    formRekon.value.catatan = '';
    await fetchRekonsiliasi();
  } catch (err) {
    console.error('Error submitting rekonsiliasi:', err);
    tampilkanNotif('Gagal Menyimpan', err.response?.data?.message || 'Gagal menyimpan rekonsiliasi kas.');
  } finally {
    isSubmitting.value = false;
  }
};

const bukaModalVerifikasi = (row) => {
  selectedRekon.value = row;
  catatanVerifikasi.value = row.catatan || '';
  isVerifikasiModalOpen.value = true;
};

const submitVerifikasi = async () => {
  if (!selectedRekon.value) return;
  try {
    isVerifying.value = true;
    await api.put(`/laporan/rekonsiliasi-kas/${selectedRekon.value.id_rekonsiliasi}/verifikasi`, {
      catatan: catatanVerifikasi.value || null
    });
    isVerifikasiModalOpen.value = false;
    selectedRekon.value = null;
    tampilkanNotif('Berhasil', 'Setoran kas telah diverifikasi.');
    await fetchRekonsiliasi();
  } catch (err) {
    console.error('Error verifying rekonsiliasi:', err);
    tampilkanNotif('Gagal Verifikasi', err.response?.data?.message || 'Gagal memverifikasi rekonsiliasi kas.');
  } finally {
    isVerifying.value = false;
  }
};

onMounted(() => {
  fetchKasirOptions();
  fetchRekonsiliasi();
});
</script>

<template>
  <component :is="embedded ? 'div' : 'main'" :class="embedded ? 'flex-1 flex flex-col gap-6' : 'flex-1 flex flex-col h-full overflow-hidden bg-white w-full'">
    <header v-if="!embedded" class="px-4 sm:px-8 py-4 sm:py-6 border-b border-slate-200 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 flex-shrink-0 bg-white">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold text-slate-800">Rekonsiliasi Kas Harian</h1>
        <p class="text-xs sm:text-sm text-slate-500 mt-1">Pencocokan penjualan tunai, voucher, dan uang fisik di laci kasir per shift.</p>
      </div>
      <span v-if="isCashier" class="px-3 py-1.5 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold whitespace-nowrap">
        Mode Kasir: {{ user?.nama_pengguna || user?.username }}
      </span>
    </header>

    <div :class="embedded ? 'flex flex-col gap-6' : 'flex-1 overflow-auto bg-slate-50 p-4 sm:p-8 flex flex-col gap-6'">
      <!-- Filter Bar -->
      <div class="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-wrap justify-between items-end gap-4">
        <div class="flex flex-wrap gap-4 items-end">
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Tanggal Operasional</label>
            <input type="date" v-model="tanggalFilter" class="border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600">
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Modal Awal Laci (Rp)</label>
            <input type="number" v-model.number="modalAwalFilter" min="0" class="w-44 border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600">
          </div>
          <div v-if="canFilterKasir && daftarKasir.length > 0">
            <label class="block text-xs font-semibold text-slate-600 mb-1">Filter Kasir</label>
            <select v-model="selectedKasirId" class="border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-blue-600">
              <option value="">Semua Kasir</option>
              <option v-for="k in daftarKasir" :key="k.id_pengguna" :value="k.id_pengguna">
                {{ k.nama_pengguna }} ({{ k.nama_role }})
              </option>
            </select>
          </div>
          <button @click="fetchRekonsiliasi" class="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2 rounded-md text-sm h-[38px] whitespace-nowrap">
            Hitung &amp; Segarkan
          </button>
        </div>
        <div class="text-xs text-slate-500">
          Total transaksi tercatat: <b class="text-slate-800">{{ ringkasanKas.jumlah_transaksi }}</b> transaksi
        </div>
      </div>

      <div v-if="errorMessage" class="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
        {{ errorMessage }}
      </div>

      <!-- Summary Cards Realtime -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <p class="text-[11px] font-bold uppercase text-slate-400">Total Omzet</p>
          <p class="text-xl font-black text-slate-800 mt-1">{{ formatRupiah(ringkasanKas.total_omzet) }}</p>
          <p class="text-[11px] text-slate-500 mt-1">{{ ringkasanKas.jumlah_transaksi }} transaksi</p>
        </div>
        <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <p class="text-[11px] font-bold uppercase text-slate-400">Transaksi Tunai Bersih</p>
          <p class="text-xl font-black text-emerald-700 mt-1">{{ formatRupiah(ringkasanKas.total_transaksi_tunai) }}</p>
          <p class="text-[11px] text-slate-500 mt-1">Cash fisik masuk</p>
        </div>
        <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <p class="text-[11px] font-bold uppercase text-slate-400">Total Voucher</p>
          <p class="text-xl font-black text-indigo-700 mt-1">{{ formatRupiah(ringkasanKas.total_voucher) }}</p>
          <p class="text-[11px] text-slate-500 mt-1">Potongan saldo anggota</p>
        </div>
        <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
          <p class="text-[11px] font-bold uppercase text-slate-400">Non-Tunai / Kredit</p>
          <p class="text-xl font-black text-amber-700 mt-1">{{ formatRupiah(ringkasanKas.total_non_tunai) }}</p>
          <p class="text-[11px] text-slate-500 mt-1">QRIS / Transfer / Kredit</p>
        </div>
        <div class="bg-gradient-to-br from-blue-600 to-blue-700 text-white rounded-xl p-4 shadow-sm">
          <p class="text-[11px] font-bold uppercase text-blue-100">Uang Seharusnya di Laci</p>
          <p class="text-xl font-black mt-1">{{ formatRupiah(ringkasanKas.uang_seharusnya_di_laci) }}</p>
          <p class="text-[11px] text-blue-100 mt-1">Modal {{ formatRupiah(ringkasanKas.modal_awal) }} + Tunai</p>
        </div>
      </div>

      <!-- Form Pencocokan + Riwayat -->
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <!-- Form Verifikasi Uang Fisik -->
        <div class="lg:col-span-4 bg-white border border-slate-200 rounded-xl shadow-sm p-6 flex flex-col gap-4 h-fit">
          <div>
            <h2 class="text-base font-bold text-slate-800">Input Tutup Shift &amp; Uang Fisik</h2>
            <p class="text-xs text-slate-500 mt-0.5">Hitung uang tunai fisik di laci lalu simpan laporan tutup shift.</p>
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Shift Kasir</label>
            <select v-model="formRekon.shift" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm bg-white focus:outline-none focus:border-blue-600">
              <option value="Pagi">Pagi</option>
              <option value="Siang">Siang</option>
              <option value="Malam">Malam</option>
              <option value="Harian">Harian</option>
            </select>
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Uang Tunai Fisik di Laci (Rp) <span class="text-red-500">*</span></label>
            <input
              type="number"
              v-model="formRekon.uang_fisik"
              min="0"
              placeholder="Contoh: 400000"
              class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm font-semibold focus:outline-none focus:border-blue-600"
            >
          </div>

          <div v-if="previewSelisih" class="p-3 rounded-lg border text-sm flex justify-between items-center"
            :class="{
              'bg-green-50 border-green-200 text-green-800': previewSelisih.status === 'Sesuai',
              'bg-blue-50 border-blue-200 text-blue-800': previewSelisih.status === 'Lebih',
              'bg-red-50 border-red-200 text-red-800': previewSelisih.status === 'Kurang'
            }"
          >
            <div>
              <span class="text-xs block font-semibold">Selisih Laci ({{ previewSelisih.status }})</span>
              <span class="font-black text-base">{{ formatRupiah(previewSelisih.selisih) }}</span>
            </div>
            <span class="px-2.5 py-1 rounded-full text-xs font-bold bg-white/80">{{ previewSelisih.status }}</span>
          </div>

          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Catatan Shift / Keterangan Selisih</label>
            <textarea
              v-model="formRekon.catatan"
              rows="2"
              placeholder="Contoh: Setoran shift pagi cocok, uang pecahan rapi"
              class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600"
            ></textarea>
          </div>

          <button
            @click="submitRekonsiliasi"
            :disabled="isSubmitting || !hasUangFisikInput"
            class="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-lg text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {{ isSubmitting ? 'Menyimpan...' : 'Simpan Rekonsiliasi Kas' }}
          </button>
        </div>

        <!-- Tabel Riwayat Rekonsiliasi -->
        <div class="lg:col-span-8 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col overflow-hidden min-h-[380px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
            <h2 class="font-bold text-slate-700">Riwayat Setoran &amp; Verifikasi Kas</h2>
            <span class="text-xs text-slate-500">{{ riwayatRekonsiliasi.length }} catatan</span>
          </div>

          <div class="flex-1 overflow-auto">
            <table class="w-full text-left text-xs text-slate-600">
              <thead class="bg-slate-100 text-slate-600 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-3">Shift &amp; Kasir</th>
                  <th class="px-4 py-3 text-right">Uang Sistem</th>
                  <th class="px-4 py-3 text-right">Uang Fisik</th>
                  <th class="px-4 py-3 text-right">Selisih</th>
                  <th class="px-4 py-3 text-center">Status Kas</th>
                  <th class="px-4 py-3 text-center">Verifikasi</th>
                  <th v-if="canVerify" class="px-4 py-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoading">
                  <td :colspan="canVerify ? 7 : 6" class="px-4 py-10 text-center text-slate-400">Memuat riwayat rekonsiliasi...</td>
                </tr>
                <tr v-else-if="riwayatRekonsiliasi.length === 0">
                  <td :colspan="canVerify ? 7 : 6" class="px-4 py-10 text-center text-slate-400">Belum ada setoran rekonsiliasi untuk tanggal ini.</td>
                </tr>
                <tr v-else v-for="row in riwayatRekonsiliasi" :key="row.id_rekonsiliasi" class="border-b border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-3">
                    <div class="font-bold text-slate-800">{{ row.shift }} · {{ row.nama_kasir || row.username_kasir || '-' }}</div>
                    <div class="text-[11px] text-slate-400">{{ formatDateTime(row.created_at) }}</div>
                    <div v-if="row.catatan" class="text-[11px] text-slate-500 italic mt-0.5">{{ row.catatan }}</div>
                  </td>
                  <td class="px-4 py-3 text-right font-semibold">{{ formatRupiah(row.uang_sistem) }}</td>
                  <td class="px-4 py-3 text-right font-bold text-slate-800">{{ formatRupiah(row.uang_fisik) }}</td>
                  <td class="px-4 py-3 text-right font-bold" :class="Number(row.selisih) < 0 ? 'text-red-600' : (Number(row.selisih) > 0 ? 'text-blue-600' : 'text-green-600')">
                    {{ formatRupiah(row.selisih) }}
                  </td>
                  <td class="px-4 py-3 text-center">
                    <span class="px-2 py-0.5 rounded font-bold text-[10px]"
                      :class="{
                        'bg-green-100 text-green-700': row.status === 'Sesuai',
                        'bg-blue-100 text-blue-700': row.status === 'Lebih',
                        'bg-red-100 text-red-700': row.status === 'Kurang'
                      }"
                    >
                      {{ row.status }}
                    </span>
                  </td>
                  <td class="px-4 py-3 text-center">
                    <span class="px-2 py-0.5 rounded font-bold text-[10px]"
                      :class="row.status_verifikasi === 'Terverifikasi' ? 'bg-emerald-100 text-emerald-700' : 'bg-yellow-100 text-yellow-700'"
                    >
                      {{ row.status_verifikasi }}
                    </span>
                    <div v-if="row.nama_verifikator" class="text-[10px] text-slate-400 mt-0.5">oleh {{ row.nama_verifikator }}</div>
                  </td>
                  <td v-if="canVerify" class="px-4 py-3 text-center">
                    <button
                      v-if="row.status_verifikasi !== 'Terverifikasi'"
                      @click="bukaModalVerifikasi(row)"
                      class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-2.5 py-1 rounded text-[11px]"
                    >
                      Verifikasi
                    </button>
                    <span v-else class="text-[11px] text-slate-400">Selesai</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>

    <!-- MODAL VERIFIKASI BENDAHARA -->
    <div v-if="isVerifikasiModalOpen && selectedRekon" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-md rounded-xl shadow-xl overflow-hidden">
        <div class="px-6 py-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
          <h3 class="font-bold text-lg text-slate-800">Verifikasi Setoran Kasir</h3>
          <button @click="isVerifikasiModalOpen = false" class="text-slate-400 hover:text-slate-600">✕</button>
        </div>
        <div class="p-6 flex flex-col gap-4 text-sm">
          <div class="bg-slate-50 p-3 rounded-lg border border-slate-200">
            <div>Kasir: <b>{{ selectedRekon.nama_kasir }}</b> (Shift {{ selectedRekon.shift }})</div>
            <div>Uang Sistem: <b>{{ formatRupiah(selectedRekon.uang_sistem) }}</b></div>
            <div>Uang Fisik: <b>{{ formatRupiah(selectedRekon.uang_fisik) }}</b> ({{ selectedRekon.status }}: {{ formatRupiah(selectedRekon.selisih) }})</div>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Catatan Verifikator</label>
            <textarea v-model="catatanVerifikasi" rows="2" placeholder="Contoh: Cocok diterima bendahara" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm"></textarea>
          </div>
        </div>
        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-3">
          <button @click="isVerifikasiModalOpen = false" class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md">Batal</button>
          <button @click="submitVerifikasi" :disabled="isVerifying" class="px-4 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md">
            {{ isVerifying ? 'Memverifikasi...' : 'Konfirmasi Verifikasi' }}
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL NOTIFIKASI -->
    <div v-if="isNotifModalOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-sm rounded-xl shadow-xl p-6 text-center">
        <h3 class="font-bold text-lg text-slate-800 mb-2">{{ notifTitle }}</h3>
        <p class="text-sm text-slate-500 mb-4">{{ notifMessage }}</p>
        <button @click="isNotifModalOpen = false" class="px-6 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-md w-full">Tutup</button>
      </div>
    </div>
  </component>
</template>
