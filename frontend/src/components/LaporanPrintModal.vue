<script setup>
import { computed } from 'vue';
import { KOP_RESMI, formatTanggalIndo } from '../utils/laporanExport';

const props = defineProps({
  isOpen: {
    type: Boolean,
    default: false,
  },
  title: {
    type: String,
    default: 'LAPORAN RESMI KOPERASI',
  },
  subtitle: {
    type: String,
    default: '',
  },
  periode: {
    type: String,
    default: '',
  },
  summaryCards: {
    type: Array,
    default: () => [],
  },
  columns: {
    type: Array,
    default: () => [],
  },
  rows: {
    type: Array,
    default: () => [],
  },
  totalRow: {
    type: Array,
    default: null,
  },
});

const emit = defineEmits(['close']);

const tanggalTTD = computed(() => `${KOP_RESMI.kota}, ${formatTanggalIndo(new Date())}`);

const alignClass = (align) => {
  if (align === 'right') return 'text-right';
  if (align === 'center') return 'text-center';
  return 'text-left';
};

const cetakPDF = () => {
  window.print();
};
</script>

<template>
  <div
    v-if="isOpen"
    class="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto"
    role="dialog"
    aria-modal="true"
    aria-labelledby="laporan-print-modal-title"
  >
    <div class="bg-white w-full max-w-5xl rounded-xl shadow-2xl flex flex-col overflow-hidden my-auto max-h-[92vh]">
      <!-- Modal Action Header (hidden when printing) -->
      <div class="px-6 py-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center print:hidden">
        <div>
          <h3 id="laporan-print-modal-title" class="font-bold text-slate-800 text-base">
            Pratinjau Cetak / Export PDF Resmi
          </h3>
          <p class="text-xs text-slate-500">Pilih "Save as PDF" pada dialog cetak browser untuk menyimpan dokumen PDF resmi.</p>
        </div>
        <div class="flex items-center gap-2">
          <button
            type="button"
            @click="emit('close')"
            class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md transition-colors"
          >
            Tutup
          </button>
          <button
            type="button"
            @click="cetakPDF"
            class="px-4 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-md shadow-sm transition-colors flex items-center gap-2"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
            </svg>
            Cetak / Simpan PDF
          </button>
        </div>
      </div>

      <!-- Printable Official Document Area -->
      <div class="p-8 overflow-y-auto flex-1 bg-white" id="printable-report">
        <!-- Kop Resmi Koperasi Tribuana IV -->
        <div class="text-center border-b-2 border-slate-800 pb-4 mb-5">
          <h1 class="text-lg font-black tracking-wide text-slate-900">{{ KOP_RESMI.instansi }}</h1>
          <p class="text-xs font-bold tracking-wider text-slate-700 mt-0.5">{{ KOP_RESMI.subInstansi }}</p>
          <p class="text-[11px] text-slate-600 mt-0.5">{{ KOP_RESMI.alamat }}</p>
        </div>

        <!-- Judul & Periode Laporan -->
        <div class="text-center mb-5">
          <h2 class="text-base font-bold uppercase text-slate-900">{{ title }}</h2>
          <p v-if="subtitle" class="text-xs text-slate-600 mt-0.5">{{ subtitle }}</p>
          <p v-if="periode" class="text-xs font-semibold text-slate-700 mt-1">Periode: {{ periode }}</p>
        </div>

        <!-- Ringkasan KPI -->
        <div
          v-if="summaryCards.length > 0"
          class="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5"
        >
          <div
            v-for="(card, idx) in summaryCards"
            :key="idx"
            class="border border-slate-300 rounded-md p-3 bg-slate-50"
          >
            <div class="text-[10px] font-bold uppercase text-slate-500">{{ card.label }}</div>
            <div class="text-sm font-black text-slate-900 mt-0.5">{{ card.value }}</div>
            <div v-if="card.sub" class="text-[10px] text-slate-500 mt-0.5">{{ card.sub }}</div>
          </div>
        </div>

        <!-- Tabel Data -->
        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-xs text-slate-800">
            <thead>
              <tr class="bg-slate-100 text-slate-800">
                <th
                  v-for="(col, idx) in columns"
                  :key="idx"
                  class="border border-slate-300 px-2.5 py-2 font-bold uppercase text-[10px]"
                  :class="alignClass(col.align)"
                >
                  {{ col.label }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="rows.length === 0">
                <td :colspan="Math.max(columns.length, 1)" class="border border-slate-300 px-4 py-8 text-center text-slate-400">
                  Tidak ada data untuk dicetak pada periode ini.
                </td>
              </tr>
              <tr v-else v-for="(row, rIdx) in rows" :key="rIdx" class="even:bg-slate-50/60">
                <td
                  v-for="(cell, cIdx) in row"
                  :key="cIdx"
                  class="border border-slate-300 px-2.5 py-1.5"
                  :class="alignClass(columns[cIdx]?.align)"
                >
                  {{ cell }}
                </td>
              </tr>
            </tbody>
            <tfoot v-if="totalRow && totalRow.length > 0">
              <tr class="bg-slate-100 font-bold text-slate-900">
                <td
                  v-for="(cell, cIdx) in totalRow"
                  :key="cIdx"
                  class="border border-slate-300 px-2.5 py-2"
                  :class="alignClass(columns[cIdx]?.align)"
                >
                  {{ cell }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <!-- Blok Tanda Tangan Resmi -->
        <div class="grid grid-cols-2 gap-8 mt-10 text-xs text-slate-800">
          <div class="text-center">
            <p>Mengetahui,</p>
            <p class="font-bold">{{ KOP_RESMI.ketuaInstansi }}</p>
            <p>{{ KOP_RESMI.ketuaLabel }}</p>
            <div class="h-16"></div>
            <p class="font-semibold">___________________________</p>
          </div>
          <div class="text-center">
            <p>{{ tanggalTTD }}</p>
            <p class="font-bold">{{ KOP_RESMI.urusanUsahaLabel }}</p>
            <p>&nbsp;</p>
            <div class="h-16"></div>
            <p class="font-semibold">___________________________</p>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
