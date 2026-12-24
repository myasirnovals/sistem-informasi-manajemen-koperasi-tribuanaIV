<script setup>
import { ref, watch } from 'vue';
import api from '../services/api';
import {
  VOID_REASON_PRESETS,
  validateVoidItemInput,
  buildVoidItemPayload,
} from '../utils/voidCart';

const props = defineProps({
  isOpen: {
    type: Boolean,
    default: false,
  },
  item: {
    type: Object,
    default: null,
  },
  jenisKasir: {
    type: String,
    default: 'Swalayan',
  },
});

const emit = defineEmits(['close', 'authorized']);

const alasan = ref('');
const supervisorPin = ref('');
const supervisorUsername = ref('');
const errorMessage = ref('');
const isSubmitting = ref(false);

watch(
  () => props.isOpen,
  (open) => {
    if (open) {
      alasan.value = '';
      supervisorPin.value = '';
      supervisorUsername.value = '';
      errorMessage.value = '';
      isSubmitting.value = false;
    }
  }
);

const formatRupiah = (angka) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(angka || 0);
};

const pilihPresetAlasan = (preset) => {
  alasan.value = preset;
  if (errorMessage.value) errorMessage.value = '';
};

const tutupModal = () => {
  if (isSubmitting.value) return;
  emit('close');
};

const submitVoidItem = async () => {
  errorMessage.value = '';
  const check = validateVoidItemInput({
    alasan: alasan.value,
    supervisorPin: supervisorPin.value,
  });
  if (!check.valid) {
    errorMessage.value = check.message;
    return;
  }

  isSubmitting.value = true;
  try {
    const payload = buildVoidItemPayload(props.item, {
      alasan: alasan.value,
      supervisorPin: supervisorPin.value,
      username: supervisorUsername.value,
    });
    const response = await api.post('/transaksi/void-item', payload);
    emit('authorized', {
      item: props.item,
      response: response.data,
    });
  } catch (error) {
    console.error('Error void item keranjang:', error);
    errorMessage.value =
      error.response?.data?.message ||
      'Otorisasi void gagal. Periksa PIN supervisor dan coba lagi.';
  } finally {
    isSubmitting.value = false;
  }
};
</script>

<template>
  <div
    v-if="isOpen && item"
    class="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
    role="dialog"
    aria-modal="true"
    aria-labelledby="void-item-modal-title"
  >
    <div class="bg-white w-full max-w-md rounded-xl shadow-2xl flex flex-col overflow-hidden">
      <!-- Header -->
      <div class="px-6 py-4 border-b border-red-100 bg-red-50 flex justify-between items-center">
        <div class="flex items-center gap-2.5">
          <div class="w-8 h-8 rounded-full bg-red-100 text-red-600 flex items-center justify-center flex-shrink-0">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <div>
            <h3 id="void-item-modal-title" class="font-bold text-base text-red-800">Otorisasi Void Item Keranjang</h3>
            <p class="text-[11px] text-red-600">Kasir {{ jenisKasir }} · Diperlukan PIN Supervisor</p>
          </div>
        </div>
        <button
          type="button"
          @click="tutupModal"
          :disabled="isSubmitting"
          class="text-red-400 hover:text-red-600 disabled:opacity-50"
          aria-label="Tutup modal void"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>

      <!-- Body -->
      <form @submit.prevent="submitVoidItem" class="p-6 flex flex-col gap-4">
        <!-- Ringkasan Item yang akan di-void -->
        <div class="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-1 text-xs">
          <div class="flex justify-between items-start gap-2">
            <span class="text-slate-500">Barang:</span>
            <span class="font-bold text-slate-800 text-right">{{ item.nama }}</span>
          </div>
          <div class="flex justify-between items-center">
            <span class="text-slate-500">Qty / Harga:</span>
            <span class="font-semibold text-slate-700">
              {{ item.qty }} {{ item.satuan || 'Unit' }} × {{ formatRupiah(item.harga) }}
            </span>
          </div>
          <div class="flex justify-between items-center pt-1.5 border-t border-slate-200">
            <span class="text-slate-600 font-semibold">Nominal Batal:</span>
            <span class="font-black text-red-600 text-sm">{{ formatRupiah(item.subtotal) }}</span>
          </div>
        </div>

        <!-- Alasan Pembatalan -->
        <div>
          <label for="void-alasan-input" class="block text-xs font-semibold text-slate-700 mb-1">
            Alasan Pembatalan (Void) <span class="text-red-500">*</span>
          </label>
          <div class="flex flex-wrap gap-1.5 mb-2">
            <button
              v-for="preset in VOID_REASON_PRESETS"
              :key="preset"
              type="button"
              @click="pilihPresetAlasan(preset)"
              class="px-2 py-1 text-[11px] rounded border transition-colors"
              :class="alasan === preset ? 'bg-red-600 text-white border-red-600 font-semibold' : 'bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200'"
            >
              {{ preset }}
            </button>
          </div>
          <input
            id="void-alasan-input"
            type="text"
            v-model="alasan"
            placeholder="Tuliskan alasan penghapusan item..."
            class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm text-slate-800 focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500"
            required
          >
        </div>

        <!-- PIN Supervisor -->
        <div>
          <label for="void-pin-input" class="block text-xs font-semibold text-slate-700 mb-1">
            PIN Supervisor / Admin Sistem <span class="text-red-500">*</span>
          </label>
          <input
            id="void-pin-input"
            type="password"
            v-model="supervisorPin"
            autocomplete="off"
            placeholder="Masukkan PIN otorisasi supervisor"
            class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm text-slate-800 font-semibold tracking-wider focus:outline-none focus:border-red-500 focus:ring-1 focus:ring-red-500"
            required
          >
        </div>

        <!-- Username Supervisor (Opsional) -->
        <div>
          <label for="void-username-input" class="block text-xs font-semibold text-slate-600 mb-1">
            Username Supervisor <span class="text-slate-400 font-normal">(Opsional)</span>
          </label>
          <input
            id="void-username-input"
            type="text"
            v-model="supervisorUsername"
            autocomplete="off"
            placeholder="Kosongkan untuk verifikasi PIN semua supervisor aktif"
            class="w-full border border-slate-300 px-3 py-1.5 rounded-md text-xs text-slate-700 focus:outline-none focus:border-red-500"
          >
        </div>

        <!-- Pesan Error -->
        <div
          v-if="errorMessage"
          class="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-md text-xs font-semibold flex items-start gap-2"
          role="alert"
        >
          <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 shrink-0 mt-0.5 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>{{ errorMessage }}</span>
        </div>

        <!-- Footer Actions -->
        <div class="pt-3 border-t border-slate-200 flex justify-end gap-2.5">
          <button
            type="button"
            @click="tutupModal"
            :disabled="isSubmitting"
            class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="submit"
            :disabled="isSubmitting"
            class="px-4 py-2 text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-md shadow-sm transition-colors disabled:opacity-50"
          >
            {{ isSubmitting ? 'Memverifikasi...' : 'Otorisasi & Hapus Item' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>
