<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import api from '../services/api';
import { useAuthStore } from '../stores/auth';
import VoidItemModal from './VoidItemModal.vue';

const authStore = useAuthStore();

// ==========================================
// DATA DARI DATABASE
// ==========================================
const masterBarangSwalayan = ref([]);
const masterAnggota = ref([]);

const fetchBarang = async () => {
  try {
    const response = await api.get('/barang?limit=10000&tipe=swalayan');
    masterBarangSwalayan.value = response.data.data || response.data;
  } catch (error) {
    console.error('Error fetching barang:', error);
  }
};

const fetchAnggota = async () => {
  try {
    const res = await api.get('/anggota');
    masterAnggota.value = res.data.data || res.data;
  } catch (error) {
    console.error('Error fetching anggota:', error);
  }
};

onMounted(() => {
  fetchBarang();
  fetchAnggota();
});

// State simulasi
const searchQuery = ref('');
const uangDiterima = ref();

// Notifikasi Modal
const isNotifModalOpen = ref(false);
const notifTitle = ref('Pemberitahuan');
const notifMessage = ref('');
const tampilkanNotif = (title, message) => {
  notifTitle.value = title;
  notifMessage.value = message;
  isNotifModalOpen.value = true;
};
const tutupNotif = () => isNotifModalOpen.value = false;

// Data keranjang auto-save
const savedKeranjang = localStorage.getItem('keranjangSwalayan');
const keranjang = ref(savedKeranjang ? JSON.parse(savedKeranjang) : []);

watch(keranjang, (newVal) => {
  localStorage.setItem('keranjangSwalayan', JSON.stringify(newVal));
}, { deep: true });

// State Anggota & Pembayaran
const nrpAnggota = ref('');
const isAnggotaDropdownOpen = ref(false);
const metodePembayaran = ref('Cash'); // Cash, Kredit, QRIS, Transfer Bank
const selectedAnggotaObj = ref(null);
const nominalVoucher = ref('');

const filteredAnggota = computed(() => {
  if (!nrpAnggota.value || !Array.isArray(masterAnggota.value)) return [];
  const search = String(nrpAnggota.value).toLowerCase();
  return masterAnggota.value.filter(a => 
    String(a.nrp || '').toLowerCase().includes(search) || String(a.nama || '').toLowerCase().includes(search)
  ).slice(0, 5);
});

const selectAnggota = (anggota) => {
  nrpAnggota.value = anggota.nrp;
  selectedAnggotaObj.value = anggota;
  isAnggotaDropdownOpen.value = false;
};

const closeAnggotaDropdownDelayed = () => {
  window.setTimeout(() => {
    isAnggotaDropdownOpen.value = false;
  }, 200);
};

watch(nrpAnggota, (newVal) => {
  if (selectedAnggotaObj.value && selectedAnggotaObj.value.nrp !== newVal) {
    selectedAnggotaObj.value = null;
    nominalVoucher.value = '';
  }
});

// State untuk Diskon
const diskonRupiah = ref(0);
const diskonPersen = ref(0);

// ==========================================
// LOGIKA PERHITUNGAN MATEMATIKA
// ==========================================
const subtotalBelanja = computed(() => {
  return keranjang.value.reduce((total, item) => total + item.subtotal, 0);
});

const totalBelanjaAkhir = computed(() => {
  return Math.max(0, subtotalBelanja.value - (Number(diskonRupiah.value) || 0));
});

const totalYangHarusDibayar = computed(() => {
  return Math.max(0, totalBelanjaAkhir.value - (Number(nominalVoucher.value) || 0));
});

const kembalian = computed(() => {
  const bayar = Number(uangDiterima.value) || 0;
  if (bayar === 0 || bayar < totalYangHarusDibayar.value) return 0;
  return bayar - totalYangHarusDibayar.value;
});

watch(nominalVoucher, (newVal) => {
  if (!selectedAnggotaObj.value) {
    nominalVoucher.value = 0;
    return;
  }
  const saldo = parseFloat(selectedAnggotaObj.value.saldo_voucher || 0);
  if (totalBelanjaAkhir.value < 100000 || saldo < 100000) {
    nominalVoucher.value = 0;
    return;
  }
  const maxVoucher = Math.floor(Math.min(saldo, totalBelanjaAkhir.value) / 100000) * 100000;
  if (newVal > maxVoucher) {
    nominalVoucher.value = maxVoucher;
  } else if (newVal < 0) {
    nominalVoucher.value = 0;
  }
});

watch(totalBelanjaAkhir, (newVal) => {
  if (newVal < 100000 && nominalVoucher.value > 0) {
    nominalVoucher.value = 0;
  } else if (selectedAnggotaObj.value && nominalVoucher.value > 0) {
    const saldo = parseFloat(selectedAnggotaObj.value.saldo_voucher || 0);
    const maxVoucher = Math.floor(Math.min(saldo, newVal) / 100000) * 100000;
    if (nominalVoucher.value > maxVoucher) {
      nominalVoucher.value = maxVoucher;
    }
  }
});

// Fungsi Sinkronisasi Diskon
const hitungDariRupiah = () => {
  if (subtotalBelanja.value > 0) {
    let nominal = Number(diskonRupiah.value) || 0;
    if (nominal > subtotalBelanja.value) {
      nominal = subtotalBelanja.value;
      diskonRupiah.value = nominal;
    }
    let persen = (nominal / subtotalBelanja.value) * 100;
    diskonPersen.value = parseFloat(persen.toFixed(2));
  }
};

const hitungDariPersen = () => {
  if (subtotalBelanja.value > 0) {
    let persen = Number(diskonPersen.value) || 0;
    if (persen > 100) {
      persen = 100;
      diskonPersen.value = persen;
    }
    let nominal = (persen / 100) * subtotalBelanja.value;
    diskonRupiah.value = Math.round(nominal);
  }
};

// ==========================================
// PENCARIAN & AUTOCOMPLETE
// ==========================================
const hasilPencarian = computed(() => {
  if (searchQuery.value === '') return [];
  const query = searchQuery.value.toLowerCase();
  return masterBarangSwalayan.value.filter(item => 
    (item.nama_barang && item.nama_barang.toLowerCase().includes(query)) || 
    (item.barcode && item.barcode.toLowerCase().includes(query))
  );
});

const tambahKeFaktur = (item) => {
  if (Number(item.harga_swalayan) <= 0) {
    return tampilkanNotif('Gagal', 'Harga barang ini belum diset. Silakan hubungi admin.');
  }

  const barangAda = keranjang.value.find(b => b.id_barang === item.id_barang);
  
  if (barangAda) {
    barangAda.qty += 1;
    barangAda.subtotal = barangAda.qty * barangAda.harga;
  } else {
    keranjang.value.unshift({
      id_barang: item.id_barang,
      nama: item.nama_barang,
      satuan: item.satuan_swalayan,
      qty: 1,
      harga: item.harga_swalayan || 0,
      subtotal: item.harga_swalayan || 0,
      stok: item.stok_swalayan || 0
    });
  }
  searchQuery.value = '';
  sinkronisasiDiskon();
};

// ==========================================
// KENDALI KUANTITAS & KERANJANG
// ==========================================
const sinkronisasiDiskon = () => {
  if (keranjang.value.length === 0) {
    diskonRupiah.value = 0;
    diskonPersen.value = 0;
  } else {
    if (diskonPersen.value > 0) hitungDariPersen();
    else if (diskonRupiah.value > 0) hitungDariRupiah();
  }
};

const updateQtyManual = (index) => {
  if (keranjang.value[index].qty < 1 || keranjang.value[index].qty === '') {
    keranjang.value[index].qty = 1;
  }
  keranjang.value[index].subtotal = keranjang.value[index].qty * keranjang.value[index].harga;
  sinkronisasiDiskon();
};

// State Modal Otorisasi Void Item (US-11)
const isVoidModalOpen = ref(false);
const voidTargetIndex = ref(null);
const voidTargetItem = ref(null);

const hapusItem = (index) => {
  const item = keranjang.value[index];
  if (!item) return;
  voidTargetIndex.value = index;
  voidTargetItem.value = { ...item };
  isVoidModalOpen.value = true;
};

const tutupVoidModal = () => {
  isVoidModalOpen.value = false;
  voidTargetIndex.value = null;
  voidTargetItem.value = null;
};

const onVoidItemAuthorized = ({ response }) => {
  const idx = voidTargetIndex.value;
  const namaBarang = voidTargetItem.value?.nama || 'Item';
  if (idx !== null && idx >= 0 && idx < keranjang.value.length) {
    keranjang.value.splice(idx, 1);
    sinkronisasiDiskon();
  }
  tutupVoidModal();
  const otorisator = response?.data?.otorisator?.nama_pengguna || 'Supervisor';
  tampilkanNotif(
    'Void Berhasil',
    `"${namaBarang}" berhasil dihapus dari keranjang atas otorisasi ${otorisator} dan dicatat ke log void.`
  );
};

const setUang = (nominal) => {
  if (nominal === 'Pas') {
    uangDiterima.value = totalYangHarusDibayar.value;
  } else {
    uangDiterima.value = nominal;
  }
};

const formatRupiah = (angka) => {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(angka);
};

// Modal Struk State
const isStrukModalOpen = ref(false);
const strukData = ref(null);

const cetakStruk = () => {
  window.print();
};

const tutupStruk = () => {
  isStrukModalOpen.value = false;
  strukData.value = null;
};

const isProcessing = ref(false);

const prosesTransaksi = async () => {
  if (keranjang.value.length === 0) {
    return tampilkanNotif('Keranjang Kosong', 'Silakan tambahkan barang terlebih dahulu.');
  }

  const sisaTagihan = totalYangHarusDibayar.value;

  if (sisaTagihan > 0 && metodePembayaran.value === 'Cash' && Number(uangDiterima.value || 0) < sisaTagihan) {
    return tampilkanNotif('Uang Kurang', 'Nominal uang yang diterima kurang dari sisa tagihan.');
  }

  isProcessing.value = true;

  try {
    const itemsPayload = keranjang.value.map(item => {
      const proportion = subtotalBelanja.value > 0 ? (item.subtotal / subtotalBelanja.value) : 0;
      const itemDiskon = Math.round(proportion * (Number(diskonRupiah.value) || 0));
      
      return {
        id_barang: item.id_barang,
        quantity: item.qty,
        diskon: itemDiskon
      };
    });

    const payload = {
      jenis_transaksi: 'Swalayan',
      total_bayar: totalBelanjaAkhir.value,
      metode_pembayaran: metodePembayaran.value,
      nrp: nrpAnggota.value || null,
      nominal_voucher: Number(nominalVoucher.value) || 0,
      items: itemsPayload
    };

    const response = await api.post('/transaksi', payload);
    
    // Persiapkan Data Struk sebelum mereset keranjang
    const totalVoucher = Number(nominalVoucher.value) || 0;
    const jumlahBulanVoucher = totalVoucher > 0 ? Math.floor(totalVoucher / 100000) : 0;

    strukData.value = {
      id_transaksi: response.data.id_transaksi || Date.now(),
      waktu: new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }),
      jenis: 'SWALAYAN',
      kasir: authStore.user?.nama_pengguna || authStore.user?.username || 'Kasir Swalayan',
      anggota: selectedAnggotaObj.value ? { nama: selectedAnggotaObj.value.nama, nrp: selectedAnggotaObj.value.nrp } : null,
      items: JSON.parse(JSON.stringify(keranjang.value)),
      subtotal: subtotalBelanja.value,
      diskonRupiah: Number(diskonRupiah.value) || 0,
      totalTagihan: totalBelanjaAkhir.value,
      nominalVoucher: totalVoucher,
      jumlahBulanVoucher: jumlahBulanVoucher,
      sisaTagihan: sisaTagihan,
      metodePembayaran: metodePembayaran.value,
      uangDiterima: Number(uangDiterima.value) || 0,
      kembalian: sisaTagihan > 0 && metodePembayaran.value === 'Cash' ? kembalian.value : 0
    };

    isStrukModalOpen.value = true;

    // Reset Form Kasir
    keranjang.value = [];
    localStorage.removeItem('keranjangSwalayan');
    uangDiterima.value = '';
    diskonRupiah.value = 0;
    diskonPersen.value = 0;
    searchQuery.value = '';
    nrpAnggota.value = '';
    selectedAnggotaObj.value = null;
    nominalVoucher.value = 0;
    metodePembayaran.value = 'Cash';
    
    // Refresh stok
    await fetchBarang();

  } catch (error) {
    console.error('Error processing transaction:', error);
    tampilkanNotif('Transaksi Gagal', error.response?.data?.message || 'Terjadi kesalahan saat menyimpan transaksi.');
  } finally {
    isProcessing.value = false;
  }
};
</script>

<template>
  <!-- PERHATIKAN: Tidak ada lagi <aside> (Sidebar) dan div h-screen di sini -->
  <!-- Komponen langsung dimulai dari tag <main> -->
  <main class="flex-1 flex flex-col h-full w-full bg-slate-50 overflow-y-auto lg:overflow-hidden">
    
    <!-- Header dirapatkan -->
    <header class="px-4 sm:px-6 py-3.5 sm:py-4 bg-white border-b border-slate-200 flex-shrink-0">
      <h1 class="text-lg sm:text-xl font-bold text-slate-800">Kasir Swalayan</h1>
      <p class="text-xs sm:text-sm text-slate-500">Kasir penjualan eceran. Pindai barcode lalu tekan Enter.</p>
    </header>

    <!-- Area Transaksi -->
    <div class="flex-1 flex flex-col lg:flex-row p-3 sm:p-5 gap-4 sm:gap-5 lg:overflow-hidden">
      
      <!-- Kiri: Tabel Barang -->
      <div class="flex-1 min-w-0 flex flex-col min-h-[340px] lg:h-full border border-slate-300 bg-white rounded-lg shadow-sm overflow-hidden relative">
        <div class="relative w-full z-20">
          <div class="p-3 border-b border-slate-200 bg-slate-50 flex items-center gap-3">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
            </svg>
            <input 
              type="text" 
              v-model="searchQuery"
              placeholder="Scan barcode / cari barang..." 
              class="w-full bg-transparent border-none focus:outline-none text-base text-slate-800"
              autofocus
            >
          </div>

          <!-- DROPDOWN PENCARIAN -->
          <div v-if="searchQuery.length > 0" class="absolute w-full top-full left-0 bg-white border-b border-x border-slate-300 shadow-lg max-h-60 overflow-y-auto rounded-b-md">
            <ul v-if="hasilPencarian.length > 0">
              <li 
                v-for="item in hasilPencarian" 
                :key="item.id_barang"
                @click="tambahKeFaktur(item)"
                class="px-4 py-3 hover:bg-blue-50 cursor-pointer border-b border-slate-100 flex justify-between items-center transition-colors"
              >
                <div>
                  <span class="font-medium text-slate-800">{{ item.nama_barang }}</span>
                  <span class="text-xs text-slate-500 ml-2">({{ item.satuan_swalayan || '-' }})</span>
                  <span class="text-xs font-bold text-blue-600 ml-2">Stok: {{ item.stok_swalayan || 0 }}</span>
                </div>
                <span v-if="Number(item.harga_swalayan) > 0" class="text-sm font-bold text-slate-600">{{ formatRupiah(item.harga_swalayan) }}</span>
                <span v-else class="text-xs font-bold text-red-500 italic">Harga belum diset</span>
              </li>
            </ul>
            <div v-else class="px-4 py-3 text-sm text-slate-500 bg-slate-50 text-center">
              Barang tidak ditemukan.
            </div>
          </div>
        </div>

        <div class="flex-1 overflow-auto z-10">
          <table class="w-full text-left text-sm text-slate-600">
            <thead class="bg-slate-100 text-slate-700 uppercase font-semibold text-xs sticky top-0 border-b border-slate-200">
              <tr>
                <th class="px-4 py-2.5 w-2/5">Barang</th>
                <th class="px-2 py-2.5 w-1/6 text-center">Stok</th>
                <th class="px-2 py-2.5 w-1/6 text-center">Qty</th>
                <th class="px-4 py-2.5 w-1/6 text-right">Harga</th>
                <th class="px-4 py-2.5 text-right">Subtotal</th>
                <th class="px-3 py-2.5 w-10 text-center"></th>
              </tr>
            </thead>
            <tbody>
              <tr v-if="keranjang.length === 0">
                <td colspan="6" class="px-4 py-10 text-center text-slate-400">Keranjang kosong.</td>
              </tr>
              <tr v-else class="border-b border-slate-100 hover:bg-slate-50 transition-colors" v-for="(item, index) in keranjang" :key="index">
                <td class="px-4 py-2 font-medium text-slate-800">{{ item.nama }}</td>
                <td class="px-2 py-2 text-center text-slate-500 font-semibold">{{ item.stok }}</td>
                
                <td class="px-2 py-2">
                  <div class="flex items-center justify-center">
                    <input 
                      type="number" 
                      v-model="item.qty" 
                      @input="updateQtyManual(index)"
                      min="1"
                      class="w-16 h-8 text-center font-bold text-slate-800 border border-slate-300 rounded focus:outline-none focus:border-blue-500 bg-white"
                      title="Ketik jumlah barang"
                    >
                  </div>
                </td>

                <td class="px-4 py-2 text-right">{{ formatRupiah(item.harga) }}</td>
                <td class="px-4 py-2 text-right font-bold text-slate-800">{{ formatRupiah(item.subtotal) }}</td>
                
                <!-- HAPUS / VOID ITEM (US-11) -->
                <td class="px-3 py-2 text-center">
                  <button 
                    @click="hapusItem(index)" 
                    class="text-slate-400 hover:text-red-600 hover:bg-red-50 p-1.5 rounded transition-all focus:outline-none" 
                    title="Void / Hapus barang (Perlu PIN Supervisor)"
                    aria-label="Void atau hapus barang"
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                    </svg>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Kanan: Panel Pembayaran -->
      <div class="w-full lg:w-[360px] xl:w-[380px] flex-shrink-0 flex flex-col lg:h-full bg-white border border-slate-300 rounded-lg shadow-sm p-3.5 justify-between lg:overflow-hidden">
        
        <div class="flex-1 overflow-y-auto pr-1.5 space-y-2">
          <h3 class="text-base font-bold text-slate-800 border-b border-slate-200 pb-1 sticky top-0 bg-white z-10">Pembayaran</h3>

          <!-- Keanggotaan -->
          <div>
            <label class="text-xs font-semibold text-slate-800 block mb-1">NRP Anggota (Opsional)</label>
            <div class="relative">
              <input 
                type="text" v-model="nrpAnggota"
                @focus="isAnggotaDropdownOpen = true"
                @blur="closeAnggotaDropdownDelayed"
                class="w-full border border-slate-300 px-2.5 py-1.5 rounded text-sm text-slate-800 focus:outline-none focus:border-blue-600"
                placeholder="Masukkan NRP / ID Anggota..."
              >
              <!-- Dropdown Pencarian Anggota -->
              <ul 
                v-if="isAnggotaDropdownOpen && filteredAnggota.length > 0" 
                class="absolute z-10 w-full mt-1 bg-white border border-slate-200 rounded-md shadow-lg overflow-hidden"
              >
                <li 
                  v-for="anggota in filteredAnggota" :key="anggota.nrp"
                  @click="selectAnggota(anggota)"
                  class="px-4 py-2 hover:bg-blue-50 cursor-pointer border-b border-slate-100 last:border-b-0"
                >
                  <div class="font-bold text-sm text-slate-800">{{ anggota.nrp }}</div>
                  <div class="text-xs text-slate-500">{{ anggota.nama }}</div>
                </li>
              </ul>
            </div>
            <div v-if="selectedAnggotaObj" class="mt-1 flex justify-between items-center text-xs">
              <span class="text-slate-500">Saldo Voucher:</span>
              <span class="font-bold text-indigo-600">{{ formatRupiah(selectedAnggotaObj.saldo_voucher) }}</span>
            </div>
          </div>

          <!-- Ringkasan -->
          <div class="flex justify-between items-center text-slate-600 text-xs pt-1">
            <span>Total item</span>
            <span class="font-bold text-slate-800">{{ keranjang.length }}</span>
          </div>
          <div class="flex justify-between items-center text-slate-600 text-xs border-b border-slate-100 pb-1.5">
            <span>Subtotal Barang</span>
            <span class="font-bold text-slate-800">{{ formatRupiah(subtotalBelanja) }}</span>
          </div>

          <!-- Diskon -->
          <div>
            <label class="text-xs font-semibold text-slate-800 block mb-1">Diskon (Otomatis Terhitung)</label>
            <div class="flex gap-2">
              <div class="relative w-2/3">
                <span class="absolute left-2.5 top-1.5 text-slate-400 text-sm font-bold">Rp</span>
                <input 
                  type="number" v-model="diskonRupiah" @input="hitungDariRupiah" min="0"
                  class="w-full border border-slate-300 pl-8 pr-2 py-1 rounded text-sm text-slate-800 font-semibold focus:outline-none focus:border-blue-600"
                >
              </div>
              <div class="relative w-1/3">
                <input 
                  type="number" v-model="diskonPersen" @input="hitungDariPersen" min="0" max="100" step="0.01"
                  class="w-full border border-slate-300 pl-2 pr-6 py-1 rounded text-sm text-slate-800 font-semibold focus:outline-none focus:border-blue-600"
                >
                <span class="absolute right-2.5 top-1.5 text-slate-400 text-sm font-bold">%</span>
              </div>
            </div>
          </div>

          <!-- TOTAL BAYAR (Sebenarnya) -->
          <div class="flex justify-between items-end bg-blue-50 p-2.5 rounded border border-blue-100">
            <span class="text-blue-800 text-xs font-bold pb-0.5">TOTAL TAGIHAN</span>
            <span class="text-xl font-black text-blue-600">{{ formatRupiah(totalBelanjaAkhir) }}</span>
          </div>

          <!-- Bayar dengan Voucher -->
          <div v-if="selectedAnggotaObj && parseFloat(selectedAnggotaObj.saldo_voucher || 0) > 0" class="p-2.5 bg-indigo-50 border border-indigo-100 rounded-lg space-y-1">
            <div class="flex justify-between items-center">
              <label class="text-xs font-bold text-indigo-900">Gunakan Voucher</label>
              <span class="text-[11px] font-medium text-indigo-700">Saldo: {{ formatRupiah(selectedAnggotaObj.saldo_voucher) }}</span>
            </div>
            
            <div v-if="totalBelanjaAkhir < 100000" class="text-xs text-amber-700 bg-amber-50 p-1.5 rounded border border-amber-200 flex items-center gap-1.5 font-medium">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4 shrink-0 text-amber-600" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>
              Min. belanja Rp 100.000 untuk pakai voucher
            </div>
            <div v-else-if="parseFloat(selectedAnggotaObj.saldo_voucher || 0) < 100000" class="text-xs text-slate-500 italic">
              Saldo voucher kurang dari Rp 100.000
            </div>
            <div v-else class="flex flex-col gap-1">
              <select 
                v-model.number="nominalVoucher"
                class="w-full border border-indigo-200 px-2.5 py-1 rounded text-sm text-indigo-900 font-bold focus:outline-none focus:border-indigo-500 bg-white"
              >
                <option :value="0">0 (Tidak Pakai Voucher)</option>
                <option 
                  v-for="v in Math.floor(Math.min(parseFloat(selectedAnggotaObj.saldo_voucher || 0), totalBelanjaAkhir) / 100000)" 
                  :key="v" 
                  :value="v * 100000"
                >
                  {{ formatRupiah(v * 100000) }} ({{ v }} Bulan)
                </option>
              </select>
              <span class="text-[10px] text-indigo-600 font-medium">* Berlaku untuk seluruh barang unit Swalayan · Kelipatan Rp 100.000 · Tidak dapat diuangkan tunai</span>
            </div>
          </div>
          
          <div v-if="nominalVoucher > 0" class="flex justify-between items-end bg-slate-100 p-2 rounded border border-slate-200">
            <span class="text-slate-600 text-xs font-bold">SISA DIBAYAR</span>
            <span class="text-base font-black text-slate-800">{{ formatRupiah(totalYangHarusDibayar) }}</span>
          </div>

          <!-- Metode Pembayaran -->
          <div>
            <label class="text-xs font-semibold text-slate-800 block mb-1">Metode Pembayaran</label>
            <select v-model="metodePembayaran" class="w-full border border-slate-300 px-2.5 py-1.5 rounded text-sm text-slate-800 focus:outline-none focus:border-blue-600 font-semibold bg-white">
              <option value="Cash">Cash (Tunai)</option>
              <option value="Kredit">Kredit / Debit</option>
              <option value="QRIS">QRIS</option>
              <option value="Transfer Bank">Transfer Bank</option>
            </select>
          </div>

          <!-- Uang Diterima (Hanya Tampil Jika Cash) -->
          <div v-if="metodePembayaran === 'Cash'" class="flex flex-col gap-1">
            <label class="text-xs font-semibold text-slate-800">Uang Diterima</label>
            <input 
              type="number" v-model="uangDiterima"
              class="w-full border border-slate-300 px-2.5 py-1.5 rounded text-right text-base font-bold focus:outline-none focus:border-blue-600 bg-slate-50"
              placeholder="0"
            >
          </div>

          <div v-if="metodePembayaran === 'Cash'" class="grid grid-cols-4 gap-1">
            <button @click="setUang('Pas')" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold py-1 rounded border border-slate-300">Uang Pas</button>
            <button @click="setUang(50000)" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold py-1 rounded border border-slate-300">50 Ribu</button>
            <button @click="setUang(100000)" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold py-1 rounded border border-slate-300">100 Ribu</button>
            <button @click="setUang(200000)" class="bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold py-1 rounded border border-slate-300">200 Ribu</button>
          </div>

          <!-- Kembalian (Hanya Tampil Jika Cash) -->
          <div v-if="metodePembayaran === 'Cash'" class="flex justify-between items-center bg-slate-100 p-2 rounded border border-slate-200">
            <span class="text-xs font-semibold text-slate-600">Kembalian</span>
            <span class="text-base font-bold text-slate-800">{{ formatRupiah(kembalian) }}</span>
          </div>
        </div>

        <!-- Tombol Cetak (Sticky at bottom) -->
        <div class="flex-shrink-0 pt-2 border-t border-slate-200 bg-white">
          <p
            v-if="keranjang.length > 0 && totalYangHarusDibayar > 0 && metodePembayaran === 'Cash' && Number(uangDiterima || 0) < totalYangHarusDibayar"
            class="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5 mb-2 text-center"
          >
            Uang diterima masih kurang ({{ formatRupiah(totalYangHarusDibayar - Number(uangDiterima || 0)) }})
          </p>
          <p
            v-else-if="keranjang.length === 0"
            class="text-[11px] text-slate-500 mb-1.5 text-center"
          >
            Tambahkan barang ke keranjang untuk mengaktifkan pembayaran.
          </p>
          <button 
            @click="prosesTransaksi"
            class="w-full font-bold py-2.5 text-sm rounded transition-colors flex justify-center items-center gap-2"
            :class="(keranjang.length > 0 && (totalYangHarusDibayar === 0 || (metodePembayaran === 'Cash' && Number(uangDiterima || 0) >= totalYangHarusDibayar) || metodePembayaran !== 'Cash')) ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-md cursor-pointer' : 'bg-slate-300 text-slate-500 cursor-not-allowed'"
            :disabled="(totalYangHarusDibayar > 0 && metodePembayaran === 'Cash' && Number(uangDiterima || 0) < totalYangHarusDibayar) || isProcessing || keranjang.length === 0"
          >
            <span v-if="isProcessing">Memproses...</span>
            <span v-else>Bayar & Cetak Struk</span>
          </button>
          <p class="text-center text-[10px] text-slate-400 mt-1">Tekan F2 untuk jalan pintas</p>
        </div>

      </div>

    </div>

    <!-- MODAL STRUK / INVOICE -->
    <div v-if="isStrukModalOpen && strukData" class="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div class="bg-white w-full max-w-md rounded-xl shadow-2xl flex flex-col overflow-hidden my-auto max-h-[90vh]">
        <!-- Header Modal -->
        <div class="px-6 py-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center print:hidden">
          <h3 class="font-bold text-slate-800 flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 text-blue-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
            </svg>
            Struk Pembayaran {{ strukData.jenis }}
          </h3>
          <button @click="tutupStruk" class="text-slate-400 hover:text-slate-600">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <!-- Printable Receipt Content -->
        <div class="p-6 overflow-y-auto font-mono text-xs text-slate-800 space-y-3 bg-white" id="printable-receipt">
          <!-- Kop Koperasi -->
          <div class="text-center border-b border-dashed border-slate-300 pb-3">
            <h2 class="font-bold text-base text-slate-900 tracking-wide">KOPERASI TRIBUANA IV</h2>
            <p class="text-[11px] text-slate-600 mt-0.5">Jl. Raya Tri Buana No. 4, Cijantung</p>
            <p class="text-[10px] text-slate-500">Telp: (021) 12345678</p>
          </div>

          <!-- Info Transaksi -->
          <div class="border-b border-dashed border-slate-300 pb-2 space-y-1 text-[11px]">
            <div class="flex justify-between">
              <span class="text-slate-500">No. Trx:</span>
              <span class="font-bold text-slate-800">#TRX-{{ strukData.id_transaksi }}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-slate-500">Waktu:</span>
              <span>{{ strukData.waktu }}</span>
            </div>
            <div class="flex justify-between">
              <span class="text-slate-500">Kasir:</span>
              <span>{{ strukData.kasir }}</span>
            </div>
            <div v-if="strukData.anggota" class="flex justify-between font-semibold text-indigo-700 pt-1 border-t border-slate-100">
              <span>Anggota:</span>
              <span>{{ strukData.anggota.nama }} ({{ strukData.anggota.nrp }})</span>
            </div>
          </div>

          <!-- Rincian Item -->
          <div class="border-b border-dashed border-slate-300 pb-3">
            <div class="font-bold text-slate-500 text-[10px] uppercase mb-1.5 grid grid-cols-12 gap-1 border-b border-slate-200 pb-1">
              <span class="col-span-6">BARANG</span>
              <span class="col-span-2 text-center">QTY</span>
              <span class="col-span-4 text-right">TOTAL</span>
            </div>
            <div v-for="item in strukData.items" :key="item.id_barang" class="grid grid-cols-12 gap-1 py-1 border-b border-slate-50 last:border-b-0 text-[11px]">
              <span class="col-span-6 font-medium text-slate-800 truncate">{{ item.nama }}</span>
              <span class="col-span-2 text-center text-slate-600">{{ item.qty }}</span>
              <span class="col-span-4 text-right font-semibold text-slate-800">{{ formatRupiah(item.subtotal) }}</span>
            </div>
          </div>

          <!-- Rincian Total & Diskon -->
          <div class="space-y-1 text-[11px] border-b border-dashed border-slate-300 pb-2">
            <div class="flex justify-between">
              <span class="text-slate-600">Subtotal:</span>
              <span>{{ formatRupiah(strukData.subtotal) }}</span>
            </div>
            <div v-if="strukData.diskonRupiah > 0" class="flex justify-between text-red-600">
              <span>Diskon:</span>
              <span>-{{ formatRupiah(strukData.diskonRupiah) }}</span>
            </div>
            <div class="flex justify-between font-bold text-sm text-slate-900 pt-1 border-t border-slate-200">
              <span>TOTAL TAGIHAN:</span>
              <span>{{ formatRupiah(strukData.totalTagihan) }}</span>
            </div>
          </div>

          <!-- RINCIAN PEMBAYARAN TERSTRUKTUR -->
          <div class="bg-slate-50 p-2.5 rounded border border-slate-200 space-y-1.5 text-[11px]">
            <div class="font-bold text-[10px] uppercase text-slate-600 border-b border-slate-200 pb-1">
              RINCIAN PEMBAYARAN
            </div>
            
            <!-- Pembayaran Voucher jika ada -->
            <div v-if="strukData.nominalVoucher > 0" class="flex justify-between text-indigo-900 font-bold">
              <span>- Voucher (Jatah {{ strukData.jumlahBulanVoucher }} Bulan):</span>
              <span>{{ formatRupiah(strukData.nominalVoucher) }}</span>
            </div>

            <!-- Pembayaran Non-Voucher (Cash / QRIS / Transfer / Kredit) jika ada -->
            <div v-if="strukData.sisaTagihan > 0" class="flex justify-between text-slate-800 font-semibold">
              <span>- Pembayaran {{ strukData.metodePembayaran }}:</span>
              <span>{{ formatRupiah(strukData.sisaTagihan) }}</span>
            </div>

            <!-- Rincian Cash / Kembalian -->
            <div v-if="strukData.sisaTagihan > 0 && strukData.metodePembayaran === 'Cash'" class="pt-1.5 border-t border-slate-200 text-slate-600 text-[10px] space-y-1">
              <div class="flex justify-between">
                <span>Uang Diterima:</span>
                <span class="font-medium text-slate-800">{{ formatRupiah(strukData.uangDiterima) }}</span>
              </div>
              <div class="flex justify-between font-bold text-slate-900">
                <span>Kembalian:</span>
                <span>{{ formatRupiah(strukData.kembalian) }}</span>
              </div>
            </div>
          </div>

          <!-- Footer Struk -->
          <div class="text-center pt-2 text-[10px] text-slate-500 space-y-0.5">
            <p class="font-medium text-slate-700">*** Terima Kasih Atas Kunjungan Anda ***</p>
            <p>Barang yang sudah dibeli tidak dapat ditukar/dikembalikan</p>
          </div>
        </div>

        <!-- Modal Actions -->
        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex gap-3 justify-end print:hidden">
          <button @click="tutupStruk" class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md">
            Tutup
          </button>
          <button @click="cetakStruk" class="px-5 py-2 text-sm font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-md shadow flex items-center gap-2">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
            Cetak Struk
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL OTORISASI VOID ITEM (US-11) -->
    <VoidItemModal
      :is-open="isVoidModalOpen"
      :item="voidTargetItem"
      jenis-kasir="Swalayan"
      @close="tutupVoidModal"
      @authorized="onVoidItemAuthorized"
    />

    <!-- MODAL NOTIFIKASI -->
    <div v-if="isNotifModalOpen" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-sm rounded-xl shadow-xl flex flex-col overflow-hidden">
        <div class="p-6 flex flex-col items-center text-center">
          <div class="w-16 h-16 rounded-full flex items-center justify-center mb-4"
               :class="notifTitle.includes('Berhasil') ? 'bg-green-100 text-green-500' : 'bg-blue-100 text-blue-500'">
            <svg v-if="notifTitle.includes('Berhasil')" xmlns="http://www.w3.org/2000/svg" class="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7" />
            </svg>
            <svg v-else xmlns="http://www.w3.org/2000/svg" class="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <h3 class="font-bold text-lg text-slate-800 mb-2">{{ notifTitle }}</h3>
          <p class="text-sm text-slate-500">{{ notifMessage }}</p>
        </div>
        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-center">
          <button @click="tutupNotif" class="px-6 py-2 text-sm font-bold text-white rounded-md shadow-sm transition-colors w-full"
                  :class="notifTitle.includes('Berhasil') ? 'bg-green-600 hover:bg-green-700' : 'bg-blue-600 hover:bg-blue-700'">
            Tutup
          </button>
        </div>
      </div>
    </div>

  </main>
</template>