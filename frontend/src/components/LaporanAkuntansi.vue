<script setup>
import { ref, onMounted, computed } from 'vue';
import api from '../services/api';
import {
  Chart as ChartJS,
  Title,
  Tooltip,
  Legend,
  BarElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  ArcElement
} from 'chart.js';
import { Bar, Line, Doughnut } from 'vue-chartjs';
import RekonsiliasiKas from './RekonsiliasiKas.vue';
import LaporanPrintModal from './LaporanPrintModal.vue';
import {
  NAMA_BULAN,
  formatDateDDMMYYYY,
  formatWaktuRingkas,
  normalizeBulananReport,
  normalizeTahunanReport,
  buildHarianWorkbook,
  buildBulananWorkbook,
  buildTahunanWorkbook,
  buildSHUWorkbook,
  buildRiwayatBelanjaWorkbook,
  downloadWorkbook,
} from '../utils/laporanExport';

ChartJS.register(
  Title,
  Tooltip,
  Legend,
  BarElement,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  ArcElement
);

const activeTab = ref('Laporan Harian'); // 'Laporan Harian', 'Laporan Bulanan', 'Laporan Tahunan', 'Laporan SHU Anggota'

// Format helper
const pad2 = (n) => String(n).padStart(2, '0');
const formatLocalIsoDate = (dateObj = new Date()) => {
  return `${dateObj.getFullYear()}-${pad2(dateObj.getMonth() + 1)}-${pad2(dateObj.getDate())}`;
};

const formatRupiah = (angka) => {
  return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(angka || 0);
};

const formatDate = (dateString) => {
  if (!dateString) return '-';
  const options = { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
  return new Date(dateString).toLocaleDateString('id-ID', options);
};

const months = NAMA_BULAN;
const currentYear = new Date().getFullYear();
const yearOptions = Array.from(
  new Set([2024, 2025, 2026, 2027, currentYear - 1, currentYear, currentYear + 1])
).sort((a, b) => a - b);

// ------------------------------------
// STATE LAPORAN HARIAN
// ------------------------------------
const tanggalFilter = ref(formatLocalIsoDate());
const isLoadingHarian = ref(false);
const harianData = ref({
  ringkasan: { penjualan: {}, pembelian: {} },
  rincian_transaksi: []
});

const fetchLaporanHarian = async () => {
  isLoadingHarian.value = true;
  try {
    const res = await api.get(`/laporan/harian?tanggal=${tanggalFilter.value}`);
    harianData.value = res.data;
  } catch (err) {
    console.error('Error fetching harian:', err);
  } finally {
    isLoadingHarian.value = false;
  }
};

// Notifikasi Modal Seragam (TC-S3-04: pengganti dialog browser bawaan)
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

// Void Transaksi (Di Laporan Harian)
const isVoidModalOpen = ref(false);
const transaksiToVoid = ref(null);
const voidSupervisorPin = ref('');
const voidAlasan = ref('');
const voidErrorMessage = ref('');
const isSubmittingVoid = ref(false);

const bukaModalVoid = (trx) => {
  transaksiToVoid.value = trx;
  voidSupervisorPin.value = '';
  voidAlasan.value = '';
  voidErrorMessage.value = '';
  isVoidModalOpen.value = true;
};
const tutupModalVoid = () => {
  isVoidModalOpen.value = false;
  transaksiToVoid.value = null;
  voidSupervisorPin.value = '';
  voidAlasan.value = '';
  voidErrorMessage.value = '';
};
const submitVoid = async () => {
  voidErrorMessage.value = '';
  if (!voidAlasan.value.trim() || !voidSupervisorPin.value.trim()) {
    voidErrorMessage.value = 'Alasan pembatalan dan PIN supervisor wajib diisi.';
    return;
  }
  try {
    isSubmittingVoid.value = true;
    await api.post(`/transaksi/${transaksiToVoid.value.id_transaksi}/void`, {
      alasan: voidAlasan.value.trim(),
      supervisor_pin: voidSupervisorPin.value.trim()
    });
    tutupModalVoid();
    tampilkanNotif('Void Berhasil', 'Transaksi berhasil dibatalkan (Void) dan dicatat ke log audit.');
    await fetchLaporanHarian();
  } catch (error) {
    console.error('Error void transaksi:', error);
    voidErrorMessage.value = error.response?.data?.message || 'Gagal melakukan void transaksi.';
  } finally {
    isSubmittingVoid.value = false;
  }
};

// Riwayat Audit Void (US-11)
const isVoidLogModalOpen = ref(false);
const isLoadingVoidLogs = ref(false);
const voidLogs = ref([]);
const voidLogsError = ref('');

const bukaModalVoidLogs = async () => {
  isVoidLogModalOpen.value = true;
  isLoadingVoidLogs.value = true;
  voidLogsError.value = '';
  try {
    const res = await api.get('/transaksi/void-log');
    voidLogs.value = Array.isArray(res.data) ? res.data : [];
  } catch (error) {
    console.error('Error fetching void logs:', error);
    voidLogsError.value = error.response?.data?.message || 'Gagal memuat log audit void.';
  } finally {
    isLoadingVoidLogs.value = false;
  }
};

// Computed Charts - Harian
const doughnutOptions = { responsive: true, maintainAspectRatio: false };
const harianJenisChartData = computed(() => {
  return {
    labels: ['Swalayan', 'Grosir'],
    datasets: [{
      data: [
        parseFloat(harianData.value.ringkasan.penjualan?.total_swalayan || 0),
        parseFloat(harianData.value.ringkasan.penjualan?.total_grosir || 0)
      ],
      backgroundColor: ['#3b82f6', '#10b981'],
    }]
  }
});
const harianMetodeChartData = computed(() => {
  return {
    labels: ['Cash', 'Kredit/Debit'],
    datasets: [{
      data: [
        parseFloat(harianData.value.ringkasan.penjualan?.total_cash || 0),
        parseFloat(harianData.value.ringkasan.penjualan?.total_kredit || 0)
      ],
      backgroundColor: ['#f59e0b', '#8b5cf6'],
    }]
  }
});

// ------------------------------------
// STATE LAPORAN BULANAN (US-14)
// ------------------------------------
const now = new Date();
const selectedBulan = ref(now.getMonth() + 1);
const selectedTahunBulanan = ref(now.getFullYear());
const bulananFilterMode = ref('month'); // 'month' | 'range'
const startDateBulanan = ref(formatLocalIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
const endDateBulanan = ref(formatLocalIsoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
const isLoadingBulanan = ref(false);
const bulananData = ref({ periode: null, ringkasan: null, tren_harian: [], penjualan: [], pembelian: [] });

const syncMonthRange = (bulan, tahun) => {
  const b = Number(bulan);
  const t = Number(tahun);
  const lastDay = new Date(t, b, 0).getDate();
  startDateBulanan.value = `${t}-${pad2(b)}-01`;
  endDateBulanan.value = `${t}-${pad2(b)}-${pad2(lastDay)}`;
};

const fetchLaporanBulanan = async (mode = null) => {
  if (mode) bulananFilterMode.value = mode;
  isLoadingBulanan.value = true;
  try {
    let url;
    if (bulananFilterMode.value === 'range') {
      url = `/laporan/bulanan?startDate=${startDateBulanan.value}&endDate=${endDateBulanan.value}`;
    } else {
      syncMonthRange(selectedBulan.value, selectedTahunBulanan.value);
      url = `/laporan/bulanan?bulan=${selectedBulan.value}&tahun=${selectedTahunBulanan.value}`;
    }
    const res = await api.get(url);
    bulananData.value = res.data;
  } catch (err) {
    console.error('Error fetching bulanan:', err);
  } finally {
    isLoadingBulanan.value = false;
  }
};

const setPresetBulanan = (preset) => {
  const today = new Date();
  if (preset === 'Bulan Ini') {
    selectedBulan.value = today.getMonth() + 1;
    selectedTahunBulanan.value = today.getFullYear();
    bulananFilterMode.value = 'month';
    fetchLaporanBulanan('month');
  } else if (preset === '30 Hari') {
    const start = new Date(today);
    start.setDate(today.getDate() - 29);
    startDateBulanan.value = formatLocalIsoDate(start);
    endDateBulanan.value = formatLocalIsoDate(today);
    bulananFilterMode.value = 'range';
    fetchLaporanBulanan('range');
  }
};

const normalizedBulanan = computed(() =>
  normalizeBulananReport(bulananData.value, {
    bulan: selectedBulan.value,
    tahun: selectedTahunBulanan.value,
    startDate: startDateBulanan.value,
    endDate: endDateBulanan.value,
  })
);

const rekapHarianBulanan = computed(() => normalizedBulanan.value.rows);
const ringkasanBulanan = computed(() => normalizedBulanan.value.ringkasan);

const labelPeriodeBulanan = computed(() => {
  if (bulananFilterMode.value === 'range') {
    return `${formatDateDDMMYYYY(startDateBulanan.value)} s.d. ${formatDateDDMMYYYY(endDateBulanan.value)}`;
  }
  const namaBln = months[Number(selectedBulan.value) - 1] || '';
  return `${namaBln} ${selectedTahunBulanan.value}`;
});

// Computed Charts - Bulanan (Tren Omzet, Margin Laba & Pengeluaran Tanggal 1-31)
const lineOptions = { responsive: true, maintainAspectRatio: false };
const bulananChartData = computed(() => {
  const labels = rekapHarianBulanan.value.map((item) =>
    bulananFilterMode.value === 'range'
      ? `${item.tanggal.slice(8, 10)}/${item.tanggal.slice(5, 7)}`
      : String(item.hari || item.tanggal.slice(8, 10))
  );
  const omzetData = rekapHarianBulanan.value.map((item) => item.omzet);
  const marginData = rekapHarianBulanan.value.map((item) => item.margin_laba);
  const pengeluaranData = rekapHarianBulanan.value.map((item) => item.pengeluaran);

  return {
    labels,
    datasets: [
      {
        label: 'Omzet Penjualan',
        backgroundColor: 'rgba(59, 130, 246, 0.18)',
        borderColor: '#3b82f6',
        tension: 0.3,
        fill: true,
        data: omzetData
      },
      {
        label: 'Margin Laba',
        backgroundColor: 'rgba(16, 185, 129, 0.16)',
        borderColor: '#10b981',
        tension: 0.3,
        fill: true,
        data: marginData
      },
      {
        label: 'Pengeluaran Pembelian',
        backgroundColor: 'rgba(239, 68, 68, 0.15)',
        borderColor: '#ef4444',
        tension: 0.3,
        fill: false,
        data: pengeluaranData
      }
    ]
  };
});

// ------------------------------------
// STATE LAPORAN TAHUNAN (US-14)
// ------------------------------------
const selectedTahunTahunan = ref(now.getFullYear());
const tahunanFilterMode = ref('year'); // 'year' | 'range'
const startDateTahunan = ref(`${now.getFullYear()}-01-01`);
const endDateTahunan = ref(`${now.getFullYear()}-12-31`);
const isLoadingTahunan = ref(false);
const tahunanData = ref({ periode: null, ringkasan: null, tren_bulanan: [], penjualan: [], pembelian: [] });

const fetchLaporanTahunan = async (mode = null) => {
  if (mode) tahunanFilterMode.value = mode;
  isLoadingTahunan.value = true;
  try {
    let url;
    if (tahunanFilterMode.value === 'range') {
      url = `/laporan/tahunan?startDate=${startDateTahunan.value}&endDate=${endDateTahunan.value}`;
    } else {
      startDateTahunan.value = `${selectedTahunTahunan.value}-01-01`;
      endDateTahunan.value = `${selectedTahunTahunan.value}-12-31`;
      url = `/laporan/tahunan?tahun=${selectedTahunTahunan.value}`;
    }
    const res = await api.get(url);
    tahunanData.value = res.data;
  } catch (err) {
    console.error('Error fetching tahunan:', err);
  } finally {
    isLoadingTahunan.value = false;
  }
};

const setPresetTahunan = (preset) => {
  const today = new Date();
  if (preset === 'Tahun Ini') {
    selectedTahunTahunan.value = today.getFullYear();
    tahunanFilterMode.value = 'year';
    fetchLaporanTahunan('year');
  } else if (preset === '365 Hari') {
    const start = new Date(today);
    start.setDate(today.getDate() - 365);
    startDateTahunan.value = formatLocalIsoDate(start);
    endDateTahunan.value = formatLocalIsoDate(today);
    tahunanFilterMode.value = 'range';
    fetchLaporanTahunan('range');
  }
};

const normalizedTahunan = computed(() =>
  normalizeTahunanReport(tahunanData.value, {
    tahun: selectedTahunTahunan.value,
    startDate: startDateTahunan.value,
    endDate: endDateTahunan.value,
  })
);

const rekapBulananTahunan = computed(() => normalizedTahunan.value.rows);
const ringkasanTahunan = computed(() => normalizedTahunan.value.ringkasan);

const labelPeriodeTahunan = computed(() => {
  if (tahunanFilterMode.value === 'range') {
    return `${formatDateDDMMYYYY(startDateTahunan.value)} s.d. ${formatDateDDMMYYYY(endDateTahunan.value)}`;
  }
  return `Tahun ${selectedTahunTahunan.value}`;
});

// Computed Charts - Tahunan
const barOptions = { responsive: true, maintainAspectRatio: false };
const tahunanChartData = computed(() => {
  const labels = rekapBulananTahunan.value.map((item) => item.bulan_singkat || item.bulan_nama.substring(0, 3));
  const omzetData = rekapBulananTahunan.value.map((item) => item.omzet);
  const marginData = rekapBulananTahunan.value.map((item) => item.margin_laba);
  const pengeluaranData = rekapBulananTahunan.value.map((item) => item.pengeluaran);

  return {
    labels,
    datasets: [
      {
        label: 'Omzet Penjualan',
        backgroundColor: '#3b82f6',
        data: omzetData
      },
      {
        label: 'Margin Laba',
        backgroundColor: '#10b981',
        data: marginData
      },
      {
        label: 'Pengeluaran Gudang',
        backgroundColor: '#ef4444',
        data: pengeluaranData
      }
    ]
  };
});

// ------------------------------------
// STATE LAPORAN SHU ANGGOTA & RIWAYAT BELANJA NRP (US-15)
// ------------------------------------
const totalSHU = ref(494582400);
const porsiSimpanan = ref(50);
const porsiBelanja = ref(25);
const porsiBagiRata = ref(25);
const tahunSHU = ref(String(new Date().getFullYear()));
const includeVoucherSHU = ref(true);
const searchSHU = ref('');
const filterJenisSHU = ref('Semua');
const errorSHU = ref('');

const simulasiAnggota = ref([]);
const isLoadingSHU = ref(false);

const totalPorsiSHU = computed(() => (
  Number(porsiSimpanan.value || 0) +
  Number(porsiBelanja.value || 0) +
  Number(porsiBagiRata.value || 0)
));

const isPorsiSHUValid = computed(() => Math.abs(totalPorsiSHU.value - 100) <= 0.01);

const filteredSimulasiAnggota = computed(() => {
  const q = searchSHU.value.trim().toLowerCase();
  return simulasiAnggota.value.filter((item) => {
    const matchJenis = filterJenisSHU.value === 'Semua' || item.jenis_anggota === filterJenisSHU.value;
    const matchText = !q ||
      String(item.nama || '').toLowerCase().includes(q) ||
      String(item.nrp || '').toLowerCase().includes(q) ||
      String(item.pangkat || '').toLowerCase().includes(q);
    return matchJenis && matchText;
  });
});

const totalSimpananSeluruhAnggota = computed(() => {
  return simulasiAnggota.value.reduce((sum, item) => sum + parseFloat(item.simpanan || 0), 0);
});

const totalPembelianSeluruhAnggota = computed(() => {
  return simulasiAnggota.value.reduce((sum, item) => sum + parseFloat(item.belanja || 0), 0);
});

const totalJasaBelanjaSeluruhAnggota = computed(() => {
  return simulasiAnggota.value.reduce((sum, item) => sum + parseFloat(item.shu_belanja || 0), 0);
});

const totalSHUDibagikan = computed(() => {
  return simulasiAnggota.value.reduce((sum, item) => sum + parseFloat(item.total_diterima || 0), 0);
});

const fetchDataSHU = () => {
  hitungSimulasiSHU();
};

const hitungSimulasiSHU = async () => {
  errorSHU.value = '';
  if (!isPorsiSHUValid.value) {
    errorSHU.value = `Total porsi SHU harus tepat 100% (saat ini ${totalPorsiSHU.value}%).`;
    return;
  }
  isLoadingSHU.value = true;
  try {
    const payload = {
      total_shu: Number(totalSHU.value) || 0,
      porsi_simpanan: Number(porsiSimpanan.value) || 0,
      porsi_belanja: Number(porsiBelanja.value) || 0,
      porsi_bagi_rata: Number(porsiBagiRata.value) || 0,
      include_voucher: includeVoucherSHU.value
    };
    if (tahunSHU.value) {
      payload.tahun = Number(tahunSHU.value);
    }
    const res = await api.post('/laporan/shu', payload);
    simulasiAnggota.value = Array.isArray(res.data) ? res.data : [];
  } catch (error) {
    console.error('Error calculating SHU:', error);
    errorSHU.value = error.response?.data?.message || 'Gagal menghitung SHU dari server.';
  } finally {
    isLoadingSHU.value = false;
  }
};

// State Tab Riwayat Belanja Anggota (NRP)
const searchNRP = ref('');
const filterJenisBelanja = ref('Semua');
const filterTahunBelanja = ref(String(new Date().getFullYear()));
const isLoadingRiwayatBelanja = ref(false);
const errorRiwayatBelanja = ref('');
const ringkasanBelanjaAnggota = ref({
  total_anggota_aktif: 0,
  total_simpanan_anggota: 0,
  total_belanja_anggota: 0,
  total_belanja_swalayan: 0,
  total_belanja_grosir: 0,
  total_voucher_terpakai: 0,
  total_transaksi: 0
});
const daftarRiwayatBelanja = ref([]);

const filteredRiwayatBelanja = computed(() => {
  const q = searchNRP.value.trim().toLowerCase();
  if (!q) return daftarRiwayatBelanja.value;
  return daftarRiwayatBelanja.value.filter((item) => (
    String(item.nrp || '').toLowerCase().includes(q) ||
    String(item.nama || '').toLowerCase().includes(q) ||
    String(item.pangkat || '').toLowerCase().includes(q)
  ));
});

const fetchRiwayatBelanjaAnggota = async () => {
  isLoadingRiwayatBelanja.value = true;
  errorRiwayatBelanja.value = '';
  try {
    const params = new URLSearchParams();
    if (filterTahunBelanja.value) params.set('tahun', filterTahunBelanja.value);
    if (filterJenisBelanja.value && filterJenisBelanja.value !== 'Semua') {
      params.set('jenis_anggota', filterJenisBelanja.value);
    }
    const res = await api.get(`/laporan/riwayat-belanja-anggota?${params.toString()}`);
    ringkasanBelanjaAnggota.value = res.data?.ringkasan || ringkasanBelanjaAnggota.value;
    daftarRiwayatBelanja.value = res.data?.data || [];
  } catch (error) {
    console.error('Error fetching riwayat belanja anggota:', error);
    errorRiwayatBelanja.value = error.response?.data?.message || 'Gagal memuat riwayat belanja anggota.';
  } finally {
    isLoadingRiwayatBelanja.value = false;
  }
};

// Modal Detail Transaksi per NRP
const isDetailBelanjaModalOpen = ref(false);
const isLoadingDetailBelanja = ref(false);
const detailBelanjaMember = ref(null);
const detailBelanjaTransaksi = ref([]);

const bukaDetailBelanjaNRP = async (nrp, tahunOverride = null) => {
  isDetailBelanjaModalOpen.value = true;
  isLoadingDetailBelanja.value = true;
  detailBelanjaMember.value = null;
  detailBelanjaTransaksi.value = [];
  try {
    const params = new URLSearchParams({ nrp: String(nrp) });
    const thn = tahunOverride !== null ? tahunOverride : filterTahunBelanja.value;
    if (thn) params.set('tahun', thn);
    const res = await api.get(`/laporan/riwayat-belanja-anggota?${params.toString()}`);
    detailBelanjaMember.value = res.data?.data?.[0] || null;
    detailBelanjaTransaksi.value = res.data?.detail_transaksi || [];
  } catch (error) {
    console.error('Error fetching detail belanja NRP:', error);
  } finally {
    isLoadingDetailBelanja.value = false;
  }
};


// ------------------------------------
// EXPORT TO EXCEL & PRINT PDF RESMI (US-16)
// ------------------------------------
const exportToExcel = (jenis) => {
  if (jenis === 'Harian') {
    downloadWorkbook(
      buildHarianWorkbook({
        tanggal: tanggalFilter.value,
        harianData: harianData.value,
      })
    );
  } else if (jenis === 'Bulanan') {
    const fileSlug =
      bulananFilterMode.value === 'range'
        ? `${startDateBulanan.value}_sd_${endDateBulanan.value}`
        : `${months[Number(selectedBulan.value) - 1] || selectedBulan.value}_${selectedTahunBulanan.value}`;
    downloadWorkbook(
      buildBulananWorkbook({
        periodeLabel: labelPeriodeBulanan.value,
        fileSlug,
        ringkasan: ringkasanBulanan.value,
        rows: rekapHarianBulanan.value,
      })
    );
  } else if (jenis === 'Tahunan') {
    const fileSlug =
      tahunanFilterMode.value === 'range'
        ? `${startDateTahunan.value}_sd_${endDateTahunan.value}`
        : `${selectedTahunTahunan.value}`;
    downloadWorkbook(
      buildTahunanWorkbook({
        periodeLabel: labelPeriodeTahunan.value,
        fileSlug,
        ringkasan: ringkasanTahunan.value,
        rows: rekapBulananTahunan.value,
      })
    );
  } else if (jenis === 'SHU') {
    downloadWorkbook(
      buildSHUWorkbook({
        tahun: tahunSHU.value,
        params: {
          totalSHU: totalSHU.value,
          porsiSimpanan: porsiSimpanan.value,
          porsiBelanja: porsiBelanja.value,
          porsiBagiRata: porsiBagiRata.value,
        },
        rows: filteredSimulasiAnggota.value,
      })
    );
  } else if (jenis === 'RiwayatBelanja') {
    downloadWorkbook(
      buildRiwayatBelanjaWorkbook({
        tahun: filterTahunBelanja.value,
        rows: filteredRiwayatBelanja.value,
      })
    );
  }
};

// State Modal Pratinjau Cetak PDF Resmi
const isPrintReportOpen = ref(false);
const printReportConfig = ref({
  title: '',
  subtitle: '',
  periode: '',
  summaryCards: [],
  columns: [],
  rows: [],
  totalRow: null,
});

const bukaCetakPDF = (jenis) => {
  if (jenis === 'Harian') {
    const jual = harianData.value.ringkasan?.penjualan || {};
    const beli = harianData.value.ringkasan?.pembelian || {};
    const list = harianData.value.rincian_transaksi || [];
    const totalVoucher = list.reduce((s, t) => s + Number(t.dibayar_voucher || 0), 0);
    const totalBayar = list.reduce((s, t) => s + Number(t.total_bayar || 0), 0);

    printReportConfig.value = {
      title: 'LAPORAN PENJUALAN & PEMBELIAN HARIAN',
      subtitle: 'Rekapitulasi Transaksi Kasir & Pembelian Gudang',
      periode: formatDateDDMMYYYY(tanggalFilter.value),
      summaryCards: [
        { label: 'Total Omzet Harian', value: formatRupiah(jual.total_omzet), sub: `${list.length} transaksi` },
        { label: 'Tunai / Uang Laci', value: formatRupiah(jual.uang_seharusnya_di_laci ?? jual.total_cash), sub: `Voucher: ${formatRupiah(jual.total_voucher)}` },
        { label: 'Non-Tunai / Kredit', value: formatRupiah(jual.total_kredit), sub: `Swalayan: ${formatRupiah(jual.total_swalayan)}` },
        { label: 'Pengeluaran Gudang', value: formatRupiah(beli.total_pengeluaran), sub: `Tempo: ${formatRupiah(beli.total_beli_kredit)}` },
      ],
      columns: [
        { label: 'No', align: 'center' },
        { label: 'Nota', align: 'left' },
        { label: 'Waktu', align: 'left' },
        { label: 'Unit & Metode', align: 'left' },
        { label: 'Anggota', align: 'left' },
        { label: 'Kasir', align: 'left' },
        { label: 'Voucher', align: 'right' },
        { label: 'Total Bayar', align: 'right' },
        { label: 'Status', align: 'center' },
      ],
      rows: list.map((t, idx) => [
        idx + 1,
        `#TRX-${t.id_transaksi}`,
        formatWaktuRingkas(t.waktu_transaksi),
        `${t.jenis_transaksi || '-'} (${t.metode_pembayaran || 'Cash'})`,
        t.nama_anggota || 'Non-Anggota',
        t.nama_kasir || '-',
        formatRupiah(t.dibayar_voucher),
        formatRupiah(t.total_bayar),
        Number(t.total_bayar || 0) === 0 ? 'Void' : 'Berhasil',
      ]),
      totalRow: ['', 'TOTAL', '', '', '', `${list.length} Transaksi`, formatRupiah(totalVoucher), formatRupiah(totalBayar), ''],
    };
  } else if (jenis === 'Bulanan') {
    const r = ringkasanBulanan.value;
    printReportConfig.value = {
      title: 'LAPORAN REKAPITULASI PENJUALAN & MARGIN LABA BULANAN',
      subtitle: 'Rekapitulasi Harian Tanggal 1 s.d. Akhir Bulan',
      periode: labelPeriodeBulanan.value,
      summaryCards: [
        { label: 'Total Omzet Bulanan', value: formatRupiah(r.total_omzet), sub: `${r.total_transaksi} transaksi` },
        { label: 'Total Margin Laba', value: formatRupiah(r.total_margin_laba), sub: `Margin ${r.persentase_margin}%` },
        { label: 'Pengeluaran Gudang', value: formatRupiah(r.total_pengeluaran), sub: `Tunai: ${formatRupiah(r.total_beli_cash)}` },
        { label: 'Arus Kas Bersih', value: formatRupiah(r.laba_bersih_arus_kas), sub: `Grosir: ${formatRupiah(r.total_grosir)}` },
      ],
      columns: [
        { label: 'Tanggal', align: 'left' },
        { label: 'Trx', align: 'center' },
        { label: 'Omzet Total', align: 'right' },
        { label: 'Margin Laba', align: 'right' },
        { label: '% Margin', align: 'right' },
        { label: 'Jual Cash', align: 'right' },
        { label: 'Jual Kredit', align: 'right' },
        { label: 'Pengeluaran', align: 'right' },
      ],
      rows: rekapHarianBulanan.value.map((item) => [
        formatDateDDMMYYYY(item.tanggal),
        item.jumlah_transaksi,
        formatRupiah(item.omzet),
        formatRupiah(item.margin_laba),
        `${item.persentase_margin}%`,
        formatRupiah(item.cash_in),
        formatRupiah(item.kredit_in),
        formatRupiah(item.pengeluaran),
      ]),
      totalRow: [
        'TOTAL',
        r.total_transaksi,
        formatRupiah(r.total_omzet),
        formatRupiah(r.total_margin_laba),
        `${r.persentase_margin}%`,
        formatRupiah(r.total_cash),
        formatRupiah(r.total_kredit),
        formatRupiah(r.total_pengeluaran),
      ],
    };
  } else if (jenis === 'Tahunan') {
    const r = ringkasanTahunan.value;
    printReportConfig.value = {
      title: 'LAPORAN REKAPITULASI PENJUALAN & MARGIN LABA TAHUNAN',
      subtitle: 'Evaluasi Kinerja Unit Swalayan & Grosir per Bulan',
      periode: labelPeriodeTahunan.value,
      summaryCards: [
        { label: 'Total Omzet Tahunan', value: formatRupiah(r.total_omzet), sub: `${r.total_transaksi} transaksi` },
        { label: 'Total Margin Laba', value: formatRupiah(r.total_margin_laba), sub: `Margin ${r.persentase_margin}%` },
        { label: 'Pengeluaran Gudang', value: formatRupiah(r.total_pengeluaran), sub: `Swalayan: ${formatRupiah(r.total_swalayan)}` },
        { label: 'Arus Kas Bersih', value: formatRupiah(r.laba_bersih_arus_kas), sub: `Grosir: ${formatRupiah(r.total_grosir)}` },
      ],
      columns: [
        { label: 'Bulan', align: 'left' },
        { label: 'Trx', align: 'center' },
        { label: 'Swalayan', align: 'right' },
        { label: 'Grosir', align: 'right' },
        { label: 'Total Omzet', align: 'right' },
        { label: 'Margin Laba', align: 'right' },
        { label: '% Margin', align: 'right' },
        { label: 'Pengeluaran', align: 'right' },
      ],
      rows: rekapBulananTahunan.value.map((item) => [
        item.bulan_nama,
        item.jumlah_transaksi,
        formatRupiah(item.swalayan),
        formatRupiah(item.grosir),
        formatRupiah(item.omzet),
        formatRupiah(item.margin_laba),
        `${item.persentase_margin}%`,
        formatRupiah(item.pengeluaran),
      ]),
      totalRow: [
        'TOTAL TAHUNAN',
        r.total_transaksi,
        formatRupiah(r.total_swalayan),
        formatRupiah(r.total_grosir),
        formatRupiah(r.total_omzet),
        formatRupiah(r.total_margin_laba),
        `${r.persentase_margin}%`,
        formatRupiah(r.total_pengeluaran),
      ],
    };
  } else if (jenis === 'SHU') {
    const list = filteredSimulasiAnggota.value;
    const sum = (key) => list.reduce((acc, a) => acc + Number(a[key] || 0), 0);
    printReportConfig.value = {
      title: 'LAPORAN PEMBAGIAN SISA HASIL USAHA (SHU) ANGGOTA',
      subtitle: `Bobot Simpanan ${porsiSimpanan.value}% · Belanja ${porsiBelanja.value}% · Bagi Rata ${porsiBagiRata.value}%`,
      periode: tahunSHU.value ? `Tahun Buku ${tahunSHU.value}` : 'Semua Periode',
      summaryCards: [
        { label: 'Total Alokasi SHU', value: formatRupiah(totalSHU.value) },
        { label: 'Total Simpanan', value: formatRupiah(sum('simpanan')) },
        { label: 'Total Belanja', value: formatRupiah(sum('belanja')) },
        { label: 'SHU Dibagikan', value: formatRupiah(sum('total_diterima')), sub: `${list.length} anggota` },
      ],
      columns: [
        { label: 'No', align: 'center' },
        { label: 'NRP', align: 'left' },
        { label: 'Nama Anggota', align: 'left' },
        { label: 'Simpanan', align: 'right' },
        { label: 'Belanja', align: 'right' },
        { label: 'Jasa Simpanan', align: 'right' },
        { label: 'Jasa Belanja', align: 'right' },
        { label: 'Bagi Rata', align: 'right' },
        { label: 'Total SHU', align: 'right' },
      ],
      rows: list.map((a, idx) => [
        idx + 1,
        a.nrp,
        `${a.nama} (${a.pangkat})`,
        formatRupiah(a.simpanan),
        formatRupiah(a.belanja),
        formatRupiah(a.shu_simpanan),
        formatRupiah(a.shu_belanja),
        formatRupiah(a.shu_bagirata),
        formatRupiah(a.total_diterima),
      ]),
      totalRow: [
        '', 'TOTAL', `${list.length} Anggota`,
        formatRupiah(sum('simpanan')), formatRupiah(sum('belanja')),
        formatRupiah(sum('shu_simpanan')), formatRupiah(sum('shu_belanja')),
        formatRupiah(sum('shu_bagirata')), formatRupiah(sum('total_diterima')),
      ],
    };
  } else if (jenis === 'RiwayatBelanja') {
    const list = filteredRiwayatBelanja.value;
    const sum = (key) => list.reduce((acc, a) => acc + Number(a[key] || 0), 0);
    printReportConfig.value = {
      title: 'LAPORAN RIWAYAT BELANJA ANGGOTA (PER NRP)',
      subtitle: `Filter Jenis: ${filterJenisBelanja.value}`,
      periode: filterTahunBelanja.value ? `Tahun ${filterTahunBelanja.value}` : 'Semua Periode',
      summaryCards: [
        { label: 'Anggota Tercatat', value: `${list.length} Org` },
        { label: 'Total Simpanan', value: formatRupiah(sum('simpanan')) },
        { label: 'Total Belanja', value: formatRupiah(sum('total_belanja')) },
        { label: 'Voucher Terpakai', value: formatRupiah(sum('total_voucher_terpakai')) },
      ],
      columns: [
        { label: 'No', align: 'center' },
        { label: 'NRP', align: 'left' },
        { label: 'Nama Anggota', align: 'left' },
        { label: 'Jenis', align: 'center' },
        { label: 'Swalayan', align: 'right' },
        { label: 'Grosir', align: 'right' },
        { label: 'Total Belanja', align: 'right' },
        { label: 'Voucher', align: 'right' },
        { label: 'Trx', align: 'center' },
      ],
      rows: list.map((a, idx) => [
        idx + 1,
        a.nrp,
        a.nama,
        a.jenis_anggota,
        formatRupiah(a.belanja_swalayan),
        formatRupiah(a.belanja_grosir),
        formatRupiah(a.total_belanja),
        formatRupiah(a.total_voucher_terpakai),
        a.jumlah_transaksi,
      ]),
      totalRow: [
        '', 'TOTAL', `${list.length} Anggota`, '',
        formatRupiah(sum('belanja_swalayan')), formatRupiah(sum('belanja_grosir')),
        formatRupiah(sum('total_belanja')), formatRupiah(sum('total_voucher_terpakai')),
        sum('jumlah_transaksi'),
      ],
    };
  }

  isPrintReportOpen.value = true;
};


// INIT
onMounted(() => {
  fetchLaporanHarian();
  fetchLaporanBulanan();
  fetchLaporanTahunan();
  fetchDataSHU();
  fetchRiwayatBelanjaAnggota();
});

</script>

<template>
  <main class="flex-1 flex flex-col h-full overflow-hidden bg-white w-full">
    
    <!-- Header -->
    <header class="px-4 sm:px-8 py-4 sm:py-6 border-b border-slate-200 flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4 flex-shrink-0 bg-white">
      <div>
        <h1 class="text-xl sm:text-2xl font-bold text-slate-800">Akuntansi & Laporan</h1>
        <p class="text-sm text-slate-500 mt-1">Laporan Lengkap Penjualan, Pembelian, Rekapitulasi dan Kalkulasi SHU Anggota.</p>
      </div>
      <div class="flex flex-wrap bg-slate-100 p-1 rounded-lg gap-1 w-full xl:w-auto">
        <button 
          @click="activeTab = 'Laporan Harian'" 
          :class="activeTab === 'Laporan Harian' ? 'bg-white shadow-sm font-bold text-slate-800' : 'text-slate-500 hover:text-slate-700'"
          class="px-4 py-2 rounded-md text-sm transition-all"
        >
          Harian
        </button>
        <button 
          @click="activeTab = 'Laporan Bulanan'" 
          :class="activeTab === 'Laporan Bulanan' ? 'bg-white shadow-sm font-bold text-slate-800' : 'text-slate-500 hover:text-slate-700'"
          class="px-4 py-2 rounded-md text-sm transition-all"
        >
          Bulanan
        </button>
        <button 
          @click="activeTab = 'Laporan Tahunan'" 
          :class="activeTab === 'Laporan Tahunan' ? 'bg-white shadow-sm font-bold text-slate-800' : 'text-slate-500 hover:text-slate-700'"
          class="px-4 py-2 rounded-md text-sm transition-all"
        >
          Tahunan
        </button>
        <button 
          @click="activeTab = 'Laporan SHU Anggota'" 
          :class="activeTab === 'Laporan SHU Anggota' ? 'bg-blue-600 text-white shadow-sm font-bold' : 'text-slate-500 hover:text-slate-700'"
          class="px-4 py-2 rounded-md text-sm transition-all ml-1"
        >
          Kalkulasi SHU
        </button>
        <button 
          @click="activeTab = 'Riwayat Belanja Anggota'; fetchRiwayatBelanjaAnggota()" 
          :class="activeTab === 'Riwayat Belanja Anggota' ? 'bg-blue-600 text-white shadow-sm font-bold' : 'text-slate-500 hover:text-slate-700'"
          class="px-4 py-2 rounded-md text-sm transition-all ml-1"
        >
          Riwayat Belanja NRP
        </button>
        <button 
          @click="activeTab = 'Rekonsiliasi Kas'" 
          :class="activeTab === 'Rekonsiliasi Kas' ? 'bg-blue-600 text-white shadow-sm font-bold' : 'text-slate-500 hover:text-slate-700'"
          class="px-4 py-2 rounded-md text-sm transition-all ml-1"
        >
          Rekonsiliasi Kas
        </button>
      </div>
    </header>

    <div class="flex-1 overflow-auto bg-slate-50 p-4 sm:p-8 flex flex-col gap-6">
      
      <!-- ==============================================
           TAB: LAPORAN HARIAN
           ============================================== -->
      <div v-if="activeTab === 'Laporan Harian'" class="flex-1 flex flex-col gap-6">
        <!-- Filter Bar -->
        <div class="bg-white p-4 rounded-lg shadow-sm border border-slate-200 flex flex-wrap justify-between items-end gap-4 flex-shrink-0">
          <div class="flex flex-wrap gap-3 sm:gap-4 items-end">
            <div class="w-full sm:w-48">
              <label class="block text-xs font-semibold text-slate-600 mb-1">Pilih Tanggal</label>
              <input type="date" v-model="tanggalFilter" class="w-full border border-slate-300 px-3 py-2 rounded-md focus:outline-none focus:border-blue-600 text-sm">
            </div>
            <button @click="fetchLaporanHarian" class="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors">
              Lihat Laporan Harian
            </button>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <button @click="bukaModalVoidLogs" class="border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 font-bold py-2 px-3 rounded-md text-sm h-[38px] transition-colors flex items-center gap-1.5">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
              Riwayat Void
            </button>
            <button @click="bukaCetakPDF('Harian')" class="bg-slate-700 hover:bg-slate-800 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
              Cetak PDF
            </button>
            <button @click="exportToExcel('Harian')" class="bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
              Export to Excel
            </button>
          </div>
        </div>
        
        <!-- Summary Penjualan Harian -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl p-5 text-white shadow-sm flex flex-col gap-3">
            <h3 class="text-blue-100 text-sm font-bold uppercase tracking-wider flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" /></svg>
              Penjualan (Pemasukan)
            </h3>
            <div class="flex flex-wrap justify-between items-end gap-2 border-b border-blue-400/50 pb-3">
              <span class="text-blue-100 text-sm">Total Omzet Hari Ini</span>
              <span class="text-2xl sm:text-3xl font-bold">{{ formatRupiah(harianData.ringkasan.penjualan?.total_omzet) }}</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p class="text-blue-200 text-[11px] uppercase">Tunai (Fisik Laci Kasir)</p>
                <p class="text-lg font-bold">{{ formatRupiah(harianData.ringkasan.penjualan?.total_cash) }}</p>
              </div>
              <div>
                <p class="text-blue-200 text-[11px] uppercase">Debit / Kredit / Qris</p>
                <p class="text-lg font-bold">{{ formatRupiah(harianData.ringkasan.penjualan?.total_kredit) }}</p>
              </div>
            </div>
          </div>
          
          <div class="bg-gradient-to-br from-slate-700 to-slate-800 rounded-xl p-5 text-white shadow-sm flex flex-col gap-3">
            <h3 class="text-slate-300 text-sm font-bold uppercase tracking-wider flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" /></svg>
              Pembelian (Pengeluaran)
            </h3>
            <div class="flex flex-wrap justify-between items-end gap-2 border-b border-slate-600/50 pb-3">
              <span class="text-slate-300 text-sm">Total Pengeluaran Hari Ini</span>
              <span class="text-2xl sm:text-3xl font-bold">{{ formatRupiah(harianData.ringkasan.pembelian?.total_pengeluaran) }}</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <p class="text-slate-400 text-[11px] uppercase">Pembelian Tunai</p>
                <p class="text-lg font-bold">{{ formatRupiah(harianData.ringkasan.pembelian?.total_beli_cash) }}</p>
              </div>
              <div>
                <p class="text-slate-400 text-[11px] uppercase">Hutang / Tempo</p>
                <p class="text-lg font-bold">{{ formatRupiah(harianData.ringkasan.pembelian?.total_beli_kredit) }}</p>
              </div>
            </div>
          </div>
        </div>

        <!-- Grafik Penjualan Harian -->
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div class="bg-white border border-slate-200 rounded-lg shadow-sm p-4 flex flex-col items-center justify-center">
            <h3 class="font-bold text-slate-700 mb-4 text-center">Proporsi Sektor Penjualan</h3>
            <div class="w-56 h-56 relative flex items-center justify-center">
              <Doughnut v-if="harianData.rincian_transaksi?.length > 0" :data="harianJenisChartData" :options="doughnutOptions" />
              <div v-else class="text-slate-400 text-sm italic">Belum ada data</div>
            </div>
          </div>
          <div class="bg-white border border-slate-200 rounded-lg shadow-sm p-4 flex flex-col items-center justify-center">
            <h3 class="font-bold text-slate-700 mb-4 text-center">Proporsi Metode Pembayaran</h3>
            <div class="w-56 h-56 relative flex items-center justify-center">
              <Doughnut v-if="harianData.rincian_transaksi?.length > 0" :data="harianMetodeChartData" :options="doughnutOptions" />
              <div v-else class="text-slate-400 text-sm italic">Belum ada data</div>
            </div>
          </div>
        </div>

        <div class="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col min-h-[400px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
            <h3 class="font-bold text-slate-700">Rincian Transaksi Penjualan</h3>
            <span class="text-xs text-slate-500">{{ harianData.rincian_transaksi?.length }} transaksi tercatat</span>
          </div>
          <div class="overflow-auto flex-1">
            <table class="w-full text-left text-sm text-slate-600">
              <thead class="bg-slate-100 text-slate-600 uppercase font-bold text-[11px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-6 py-4">Waktu</th>
                  <th class="px-6 py-4">Sektor & Metode</th>
                  <th class="px-6 py-4">Pembeli & Kasir</th>
                  <th class="px-6 py-4 text-right">Nilai Transaksi</th>
                  <th class="px-6 py-4 text-center">Status</th>
                  <th class="px-6 py-4 text-center w-24">Aksi</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingHarian">
                  <td colspan="6" class="px-6 py-12 text-center text-slate-400">Memuat data...</td>
                </tr>
                <tr v-else-if="harianData.rincian_transaksi.length === 0">
                  <td colspan="6" class="px-6 py-12 text-center text-slate-400">Belum ada transaksi hari ini.</td>
                </tr>
                <tr v-else v-for="item in harianData.rincian_transaksi" :key="item.id_transaksi" class="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                  <td class="px-6 py-3 text-slate-700">
                    <div class="font-bold text-slate-800">#TRX-{{ item.id_transaksi }}</div>
                    <div class="text-[11px]">{{ formatDate(item.waktu_transaksi) }}</div>
                  </td>
                  <td class="px-6 py-3">
                    <div class="font-semibold text-slate-700">{{ item.jenis_transaksi }}</div>
                    <div class="text-[11px] text-slate-500">Metode: <b class="text-blue-600">{{ item.metode_pembayaran || 'Cash' }}</b></div>
                  </td>
                  <td class="px-6 py-3">
                    <div class="font-medium text-slate-800">{{ item.nama_anggota || 'Non-Anggota' }}</div>
                    <div class="text-[11px] text-slate-400">Kasir: {{ item.nama_kasir }}</div>
                  </td>
                  <td class="px-6 py-3 text-right font-bold text-slate-700">
                    <span :class="{'line-through text-slate-400': parseFloat(item.total_bayar) === 0}">{{ formatRupiah(item.total_bayar) }}</span>
                  </td>
                  <td class="px-6 py-3 text-center">
                    <span v-if="parseFloat(item.total_bayar) === 0" class="px-2 py-1 bg-red-100 text-red-700 text-[10px] font-bold rounded">Void</span>
                    <span v-else class="px-2 py-1 bg-green-100 text-green-700 text-[10px] font-bold rounded">Berhasil</span>
                  </td>
                  <td class="px-6 py-3 text-center">
                    <button v-if="parseFloat(item.total_bayar) > 0" @click="bukaModalVoid(item)" class="bg-red-500 hover:bg-red-600 text-white font-bold py-1.5 px-3 rounded text-xs transition-colors shadow-sm w-full">
                      Void
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- ==============================================
           TAB: LAPORAN BULANAN (US-14 & US-16)
           ============================================== -->
      <div v-if="activeTab === 'Laporan Bulanan'" class="flex-1 flex flex-col gap-6">
        <div class="bg-white p-4 rounded-lg shadow-sm border border-slate-200 flex flex-wrap justify-between items-end gap-4 flex-shrink-0">
          <div class="flex gap-3 items-end flex-wrap">
            <div class="w-40">
              <label for="filter-bulan-laporan" class="block text-xs font-semibold text-slate-600 mb-1">Pilih Bulan</label>
              <select
                id="filter-bulan-laporan"
                v-model.number="selectedBulan"
                @change="fetchLaporanBulanan('month')"
                class="w-full border border-slate-300 px-3 py-2 rounded-md focus:outline-none focus:border-blue-600 text-sm bg-white"
              >
                <option v-for="(namaBln, idx) in months" :key="idx" :value="idx + 1">{{ namaBln }}</option>
              </select>
            </div>
            <div class="w-28">
              <label for="filter-tahun-bulanan" class="block text-xs font-semibold text-slate-600 mb-1">Tahun</label>
              <select
                id="filter-tahun-bulanan"
                v-model.number="selectedTahunBulanan"
                @change="fetchLaporanBulanan('month')"
                class="w-full border border-slate-300 px-3 py-2 rounded-md focus:outline-none focus:border-blue-600 text-sm bg-white"
              >
                <option v-for="thn in yearOptions" :key="thn" :value="thn">{{ thn }}</option>
              </select>
            </div>
            <button @click="fetchLaporanBulanan('month')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors">
              Terapkan
            </button>
            <div class="flex gap-2 h-[38px] items-center">
              <button @click="setPresetBulanan('Bulan Ini')" class="border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold py-1.5 px-3 rounded-md text-xs transition-colors bg-white">
                Bulan Ini
              </button>
              <button @click="setPresetBulanan('30 Hari')" class="border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold py-1.5 px-3 rounded-md text-xs transition-colors bg-white">
                30 Hari Terakhir
              </button>
            </div>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <button @click="bukaCetakPDF('Bulanan')" class="bg-slate-700 hover:bg-slate-800 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
              Cetak PDF
            </button>
            <button @click="exportToExcel('Bulanan')" class="bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
              Export to Excel
            </button>
          </div>
        </div>

        <!-- Ringkasan KPI & Margin Laba Bulanan (US-14) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="bg-gradient-to-br from-blue-500 to-blue-600 text-white rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase tracking-wider text-blue-100">Total Omzet ({{ labelPeriodeBulanan }})</p>
            <p class="text-2xl font-black mt-1">{{ formatRupiah(ringkasanBulanan.total_omzet) }}</p>
            <p class="text-[11px] text-blue-100 mt-1">
              Swalayan: {{ formatRupiah(ringkasanBulanan.total_swalayan) }} · Grosir: {{ formatRupiah(ringkasanBulanan.total_grosir) }}
            </p>
          </div>
          <div class="bg-gradient-to-br from-emerald-500 to-emerald-600 text-white rounded-xl p-4 shadow-sm">
            <div class="flex justify-between items-center gap-2">
              <p class="text-[11px] font-bold uppercase tracking-wider text-emerald-100">Total Margin Laba</p>
              <span class="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold">
                {{ ringkasanBulanan.persentase_margin }}%
              </span>
            </div>
            <p class="text-2xl font-black mt-1">{{ formatRupiah(ringkasanBulanan.total_margin_laba) }}</p>
            <p class="text-[11px] text-emerald-100 mt-1">Dari {{ ringkasanBulanan.total_transaksi }} transaksi penjualan</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Pengeluaran Gudang</p>
            <p class="text-2xl font-black text-red-600 mt-1">{{ formatRupiah(ringkasanBulanan.total_pengeluaran) }}</p>
            <p class="text-[11px] text-slate-500 mt-1">
              Tunai: {{ formatRupiah(ringkasanBulanan.total_beli_cash) }} · Tempo: {{ formatRupiah(ringkasanBulanan.total_beli_kredit) }}
            </p>
          </div>
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Arus Kas Bersih</p>
            <p
              class="text-2xl font-black mt-1"
              :class="ringkasanBulanan.laba_bersih_arus_kas >= 0 ? 'text-slate-800' : 'text-red-600'"
            >
              {{ formatRupiah(ringkasanBulanan.laba_bersih_arus_kas) }}
            </p>
            <p class="text-[11px] text-slate-500 mt-1">Selisih omzet penjualan &amp; pembelian</p>
          </div>
        </div>

        <!-- Grafik Tren Bulanan (Tanggal 1-31) -->
        <div class="bg-white border border-slate-200 rounded-lg shadow-sm p-4 h-72 flex flex-col">
          <div class="flex justify-between items-center mb-2">
            <h3 class="font-bold text-slate-700">Tren Omzet, Margin Laba &amp; Pengeluaran Harian ({{ labelPeriodeBulanan }})</h3>
            <span class="text-xs text-slate-400">{{ rekapHarianBulanan.length }} hari</span>
          </div>
          <div class="flex-1 min-h-0 relative">
            <Line v-if="rekapHarianBulanan?.length > 0" :data="bulananChartData" :options="lineOptions" />
          </div>
        </div>

        <div class="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col min-h-[400px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
            <h3 class="font-bold text-slate-700">Rekapitulasi Harian ({{ labelPeriodeBulanan }})</h3>
            <span class="text-xs font-semibold text-emerald-700">
              Total Margin Laba: {{ formatRupiah(ringkasanBulanan.total_margin_laba) }} ({{ ringkasanBulanan.persentase_margin }}%)
            </span>
          </div>
          <div class="overflow-x-auto overflow-y-auto flex-1">
            <table class="w-full text-left text-sm text-slate-600">
              <thead class="bg-slate-100 text-slate-600 uppercase font-bold text-[11px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-3 border-r border-slate-200" rowspan="2">Tanggal</th>
                  <th class="px-3 py-3 border-r border-slate-200 text-center" rowspan="2">Trx</th>
                  <th class="px-4 py-2 border-b border-r border-slate-200 text-center" colspan="4">Pemasukan &amp; Margin Laba</th>
                  <th class="px-4 py-2 border-b border-slate-200 text-center" colspan="3">Pengeluaran (Pembelian Gudang)</th>
                </tr>
                <tr>
                  <th class="px-3 py-2 border-r border-slate-200 text-right">Omzet Total</th>
                  <th class="px-3 py-2 border-r border-slate-200 text-right bg-emerald-50 text-emerald-700">Margin Laba</th>
                  <th class="px-3 py-2 border-r border-slate-200 text-right">Cash</th>
                  <th class="px-3 py-2 border-r border-slate-200 text-right">Kredit</th>
                  
                  <th class="px-3 py-2 border-r border-slate-200 text-right">Total Keluar</th>
                  <th class="px-3 py-2 border-r border-slate-200 text-right">Tunai</th>
                  <th class="px-3 py-2 text-right">Hutang / Tempo</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingBulanan">
                  <td colspan="9" class="px-6 py-12 text-center text-slate-400">Memuat data...</td>
                </tr>
                <tr v-else v-for="item in rekapHarianBulanan" :key="item.tanggal" class="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                  <td class="px-4 py-2.5 font-semibold text-slate-800 border-r border-slate-100 whitespace-nowrap">{{ item.tanggal }}</td>
                  <td class="px-3 py-2.5 text-center text-slate-500 border-r border-slate-100">{{ item.jumlah_transaksi }}</td>
                  <td class="px-3 py-2.5 text-right font-bold text-blue-600 border-r border-slate-100 whitespace-nowrap">{{ formatRupiah(item.omzet) }}</td>
                  <td class="px-3 py-2.5 text-right font-bold text-emerald-700 bg-emerald-50/30 border-r border-slate-100 whitespace-nowrap">
                    <div>{{ formatRupiah(item.margin_laba) }}</div>
                    <div class="text-[10px] font-normal text-emerald-600">{{ item.persentase_margin }}%</div>
                  </td>
                  <td class="px-3 py-2.5 text-right text-slate-600 border-r border-slate-100 whitespace-nowrap">{{ formatRupiah(item.cash_in) }}</td>
                  <td class="px-3 py-2.5 text-right text-slate-600 border-r border-slate-100 whitespace-nowrap">{{ formatRupiah(item.kredit_in) }}</td>
                  <td class="px-3 py-2.5 text-right font-bold text-red-600 border-r border-slate-100 whitespace-nowrap">{{ formatRupiah(item.pengeluaran) }}</td>
                  <td class="px-3 py-2.5 text-right text-slate-600 border-r border-slate-100 whitespace-nowrap">{{ formatRupiah(item.cash_out) }}</td>
                  <td class="px-3 py-2.5 text-right text-slate-600 whitespace-nowrap">{{ formatRupiah(item.kredit_out) }}</td>
                </tr>
              </tbody>
              <tfoot v-if="!isLoadingBulanan && rekapHarianBulanan.length > 0" class="bg-slate-100 font-bold text-slate-800 border-t-2 border-slate-300">
                <tr>
                  <td class="px-4 py-3 border-r border-slate-200">TOTAL</td>
                  <td class="px-3 py-3 text-center border-r border-slate-200">{{ ringkasanBulanan.total_transaksi }}</td>
                  <td class="px-3 py-3 text-right text-blue-700 border-r border-slate-200 whitespace-nowrap">{{ formatRupiah(ringkasanBulanan.total_omzet) }}</td>
                  <td class="px-3 py-3 text-right text-emerald-800 bg-emerald-100/60 border-r border-slate-200 whitespace-nowrap">
                    {{ formatRupiah(ringkasanBulanan.total_margin_laba) }} ({{ ringkasanBulanan.persentase_margin }}%)
                  </td>
                  <td class="px-3 py-3 text-right border-r border-slate-200 whitespace-nowrap">{{ formatRupiah(ringkasanBulanan.total_cash) }}</td>
                  <td class="px-3 py-3 text-right border-r border-slate-200 whitespace-nowrap">{{ formatRupiah(ringkasanBulanan.total_kredit) }}</td>
                  <td class="px-3 py-3 text-right text-red-700 border-r border-slate-200 whitespace-nowrap">{{ formatRupiah(ringkasanBulanan.total_pengeluaran) }}</td>
                  <td class="px-3 py-3 text-right border-r border-slate-200 whitespace-nowrap">{{ formatRupiah(ringkasanBulanan.total_beli_cash) }}</td>
                  <td class="px-3 py-3 text-right whitespace-nowrap">{{ formatRupiah(ringkasanBulanan.total_beli_kredit) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>


      <!-- ==============================================
           TAB: LAPORAN TAHUNAN (US-14 & US-16)
           ============================================== -->
      <div v-if="activeTab === 'Laporan Tahunan'" class="flex-1 flex flex-col gap-6">
        <div class="bg-white p-4 rounded-lg shadow-sm border border-slate-200 flex flex-wrap justify-between items-end gap-4 flex-shrink-0">
          <div class="flex gap-3 items-end flex-wrap">
            <div class="w-32">
              <label for="filter-tahun-tahunan" class="block text-xs font-semibold text-slate-600 mb-1">Pilih Tahun</label>
              <select
                id="filter-tahun-tahunan"
                v-model.number="selectedTahunTahunan"
                @change="fetchLaporanTahunan('year')"
                class="w-full border border-slate-300 px-3 py-2 rounded-md focus:outline-none focus:border-blue-600 text-sm bg-white"
              >
                <option v-for="thn in yearOptions" :key="thn" :value="thn">{{ thn }}</option>
              </select>
            </div>
            <button @click="fetchLaporanTahunan('year')" class="bg-blue-600 hover:bg-blue-700 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors">
              Terapkan
            </button>
            <div class="flex gap-2 h-[38px] items-center">
              <button @click="setPresetTahunan('Tahun Ini')" class="border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold py-1.5 px-3 rounded-md text-xs transition-colors bg-white">
                Tahun Ini
              </button>
              <button @click="setPresetTahunan('365 Hari')" class="border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold py-1.5 px-3 rounded-md text-xs transition-colors bg-white">
                365 Hari Terakhir
              </button>
            </div>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <button @click="bukaCetakPDF('Tahunan')" class="bg-slate-700 hover:bg-slate-800 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
              Cetak PDF
            </button>
            <button @click="exportToExcel('Tahunan')" class="bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-4 rounded-md text-sm h-[38px] transition-colors flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
              Export to Excel
            </button>
          </div>
        </div>

        <!-- Ringkasan KPI & Margin Laba Tahunan (US-14) -->
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="bg-gradient-to-br from-blue-500 to-blue-600 text-white rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase tracking-wider text-blue-100">Total Omzet ({{ labelPeriodeTahunan }})</p>
            <p class="text-2xl font-black mt-1">{{ formatRupiah(ringkasanTahunan.total_omzet) }}</p>
            <p class="text-[11px] text-blue-100 mt-1">
              Swalayan: {{ formatRupiah(ringkasanTahunan.total_swalayan) }} · Grosir: {{ formatRupiah(ringkasanTahunan.total_grosir) }}
            </p>
          </div>
          <div class="bg-gradient-to-br from-emerald-500 to-emerald-600 text-white rounded-xl p-4 shadow-sm">
            <div class="flex justify-between items-center gap-2">
              <p class="text-[11px] font-bold uppercase tracking-wider text-emerald-100">Total Margin Laba</p>
              <span class="px-2 py-0.5 rounded-full bg-white/20 text-[11px] font-bold">
                {{ ringkasanTahunan.persentase_margin }}%
              </span>
            </div>
            <p class="text-2xl font-black mt-1">{{ formatRupiah(ringkasanTahunan.total_margin_laba) }}</p>
            <p class="text-[11px] text-emerald-100 mt-1">Dari {{ ringkasanTahunan.total_transaksi }} transaksi penjualan</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Total Pengeluaran Gudang</p>
            <p class="text-2xl font-black text-red-600 mt-1">{{ formatRupiah(ringkasanTahunan.total_pengeluaran) }}</p>
            <p class="text-[11px] text-slate-500 mt-1">Akumulasi PO pembelian gudang</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Arus Kas Bersih Tahunan</p>
            <p
              class="text-2xl font-black mt-1"
              :class="ringkasanTahunan.laba_bersih_arus_kas >= 0 ? 'text-slate-800' : 'text-red-600'"
            >
              {{ formatRupiah(ringkasanTahunan.laba_bersih_arus_kas) }}
            </p>
            <p class="text-[11px] text-slate-500 mt-1">Selisih omzet &amp; pengeluaran tahunan</p>
          </div>
        </div>

        <!-- Grafik Tren Tahunan -->
        <div class="bg-white border border-slate-200 rounded-lg shadow-sm p-4 h-72 flex flex-col">
          <h3 class="font-bold text-slate-700 mb-2">Performa Omzet, Margin Laba &amp; Pengeluaran per Bulan ({{ labelPeriodeTahunan }})</h3>
          <div class="flex-1 min-h-0 relative">
            <Bar v-if="rekapBulananTahunan?.length > 0" :data="tahunanChartData" :options="barOptions" />
          </div>
        </div>

        <div class="bg-white border border-slate-200 rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col min-h-[400px]">
          <div class="p-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
            <h3 class="font-bold text-slate-700">Rekapitulasi Bulanan ({{ labelPeriodeTahunan }})</h3>
            <span class="text-xs font-semibold text-emerald-700">
              Total Margin Laba: {{ formatRupiah(ringkasanTahunan.total_margin_laba) }} ({{ ringkasanTahunan.persentase_margin }}%)
            </span>
          </div>
          <div class="overflow-x-auto overflow-y-auto flex-1">
            <table class="w-full text-left text-sm text-slate-600">
              <thead class="bg-slate-100 text-slate-600 uppercase font-bold text-[11px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-5 py-4">Bulan</th>
                  <th class="px-4 py-4 text-center">Jml Trx</th>
                  <th class="px-4 py-4 text-right">Swalayan</th>
                  <th class="px-4 py-4 text-right">Grosir</th>
                  <th class="px-4 py-4 text-right">Total Omzet</th>
                  <th class="px-4 py-4 text-right bg-emerald-50 text-emerald-700">Margin Laba</th>
                  <th class="px-4 py-4 text-right">% Margin</th>
                  <th class="px-4 py-4 text-right text-red-700 bg-red-50">Pengeluaran Gudang</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingTahunan">
                  <td colspan="8" class="px-6 py-12 text-center text-slate-400">Memuat data...</td>
                </tr>
                <tr v-else v-for="(item, idx) in rekapBulananTahunan" :key="idx" class="border-b border-slate-100 hover:bg-slate-50 transition-colors">
                  <td class="px-5 py-3 font-semibold text-slate-800 whitespace-nowrap">{{ item.bulan_nama }}</td>
                  <td class="px-4 py-3 text-center text-slate-500">{{ item.jumlah_transaksi }}</td>
                  <td class="px-4 py-3 text-right text-slate-600 whitespace-nowrap">{{ formatRupiah(item.swalayan) }}</td>
                  <td class="px-4 py-3 text-right text-slate-600 whitespace-nowrap">{{ formatRupiah(item.grosir) }}</td>
                  <td class="px-4 py-3 text-right font-bold text-blue-600 whitespace-nowrap">{{ formatRupiah(item.omzet) }}</td>
                  <td class="px-4 py-3 text-right font-bold text-emerald-700 bg-emerald-50/30 whitespace-nowrap">{{ formatRupiah(item.margin_laba) }}</td>
                  <td class="px-4 py-3 text-right text-xs font-semibold text-emerald-600">{{ item.persentase_margin }}%</td>
                  <td class="px-4 py-3 text-right font-bold text-red-500 bg-red-50/30 whitespace-nowrap">{{ formatRupiah(item.pengeluaran) }}</td>
                </tr>
              </tbody>
              <tfoot v-if="!isLoadingTahunan && rekapBulananTahunan.length > 0" class="bg-slate-100 font-bold text-slate-800 border-t-2 border-slate-300">
                <tr>
                  <td class="px-5 py-3">TOTAL TAHUNAN</td>
                  <td class="px-4 py-3 text-center">{{ ringkasanTahunan.total_transaksi }}</td>
                  <td class="px-4 py-3 text-right whitespace-nowrap">{{ formatRupiah(ringkasanTahunan.total_swalayan) }}</td>
                  <td class="px-4 py-3 text-right whitespace-nowrap">{{ formatRupiah(ringkasanTahunan.total_grosir) }}</td>
                  <td class="px-4 py-3 text-right text-blue-700 whitespace-nowrap">{{ formatRupiah(ringkasanTahunan.total_omzet) }}</td>
                  <td class="px-4 py-3 text-right text-emerald-800 bg-emerald-100/60 whitespace-nowrap">{{ formatRupiah(ringkasanTahunan.total_margin_laba) }}</td>
                  <td class="px-4 py-3 text-right text-emerald-700">{{ ringkasanTahunan.persentase_margin }}%</td>
                  <td class="px-4 py-3 text-right text-red-700 bg-red-100/50 whitespace-nowrap">{{ formatRupiah(ringkasanTahunan.total_pengeluaran) }}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      </div>

      <!-- ==============================================
           TAB: KALKULASI SHU ANGGOTA
           ============================================== -->
      <div v-if="activeTab === 'Laporan SHU Anggota'" class="max-w-6xl mx-auto flex flex-col gap-6 w-full">
        <!-- Form Input Alokasi SHU -->
        <div class="bg-white border border-slate-200 rounded-xl shadow-sm p-6 flex flex-col gap-4">
          <div class="flex flex-wrap justify-between items-center gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 class="font-bold text-lg text-slate-800">Kalkulator Pembagian SHU Proporsional</h2>
              <p class="text-xs text-slate-500">Masukkan total alokasi SHU periode berjalan beserta bobot porsi simpanan, belanja, dan bagi rata.</p>
            </div>
            <span
              class="px-3 py-1 rounded-full text-xs font-bold"
              :class="isPorsiSHUValid ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'"
            >
              Total Porsi: {{ totalPorsiSHU }}% {{ isPorsiSHUValid ? '(Valid)' : '(Harus 100%)' }}
            </span>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <div class="lg:col-span-2">
              <label class="block text-xs font-semibold text-slate-600 mb-1">Total Alokasi SHU Periode (Rp)</label>
              <input type="number" v-model.number="totalSHU" min="0" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm font-bold focus:outline-none focus:border-blue-600">
              <p class="text-[11px] text-blue-600 font-semibold mt-1">{{ formatRupiah(totalSHU) }}</p>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Jasa Simpanan (%)</label>
              <input type="number" v-model.number="porsiSimpanan" min="0" max="100" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600">
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Jasa Belanja (%)</label>
              <input type="number" v-model.number="porsiBelanja" min="0" max="100" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600">
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Jasa Bagi Rata (%)</label>
              <input type="number" v-model.number="porsiBagiRata" min="0" max="100" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600">
            </div>
          </div>

          <div class="flex flex-wrap justify-between items-center gap-4 pt-2 border-t border-slate-100">
            <div class="flex flex-wrap items-center gap-4">
              <div class="flex items-center gap-2">
                <label class="text-xs font-semibold text-slate-600">Periode Tahun:</label>
                <select v-model="tahunSHU" class="border border-slate-300 px-3 py-1.5 rounded-md text-sm bg-white">
                  <option value="">Semua Periode</option>
                  <option value="2024">2024</option>
                  <option value="2025">2025</option>
                  <option value="2026">2026</option>
                  <option value="2027">2027</option>
                </select>
              </div>
              <label class="flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
                <input type="checkbox" v-model="includeVoucherSHU" class="rounded text-blue-600">
                Sertakan transaksi voucher dalam omzet belanja
              </label>
            </div>
            <button
              @click="hitungSimulasiSHU"
              :disabled="isLoadingSHU || !isPorsiSHUValid"
              class="bg-blue-600 hover:bg-blue-700 text-white font-bold px-5 py-2 rounded-lg text-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {{ isLoadingSHU ? 'Menghitung...' : 'Hitung Pembagian SHU' }}
            </button>
          </div>

          <div v-if="errorSHU" class="bg-red-50 border border-red-200 text-red-700 px-4 py-2 rounded text-xs font-semibold">
            {{ errorSHU }}
          </div>
        </div>

        <div class="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden flex flex-col">
          <div class="p-6 border-b border-slate-100 bg-slate-50 flex flex-col gap-4">
            <div class="flex flex-wrap justify-between items-center gap-3">
              <div>
                <h3 class="font-bold text-lg text-slate-800">Daftar Penerima SHU Anggota</h3>
                <p class="text-xs text-slate-500">Menampilkan rincian Simpanan, Belanja, Jasa Proporsional, dan Total SHU per anggota.</p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  v-model="searchSHU"
                  placeholder="Cari NRP / Nama..."
                  class="border border-slate-300 px-3 py-1.5 rounded text-xs bg-white focus:outline-none focus:border-blue-600"
                >
                <select v-model="filterJenisSHU" class="border border-slate-300 px-3 py-1.5 rounded text-xs bg-white">
                  <option value="Semua">Semua Jenis</option>
                  <option value="Militer">Militer</option>
                  <option value="PNS">PNS</option>
                  <option value="PPPK">PPPK</option>
                </select>
                <button @click="bukaCetakPDF('SHU')" :disabled="filteredSimulasiAnggota.length === 0" class="bg-slate-700 hover:bg-slate-800 text-white font-bold py-1.5 px-3 rounded text-xs transition-colors flex items-center gap-1.5 shadow-sm disabled:opacity-50">
                  <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
                  Cetak PDF
                </button>
                <button @click="exportToExcel('SHU')" :disabled="filteredSimulasiAnggota.length === 0" class="bg-green-600 hover:bg-green-700 text-white font-bold py-1.5 px-4 rounded text-xs transition-colors flex items-center gap-2 shadow-sm disabled:opacity-50">
                  <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                  Export SHU Excel
                </button>
              </div>
            </div>
            
            <!-- Ringkasan Informasi -->
            <div class="grid grid-cols-2 md:grid-cols-4 gap-4 mt-2">
              <div class="bg-slate-100 border border-slate-200 p-4 rounded-lg shadow-sm">
                <p class="text-xs text-slate-600 font-bold uppercase tracking-wider mb-1">Total Simpanan Anggota</p>
                <p class="text-lg font-black text-slate-800">{{ formatRupiah(totalSimpananSeluruhAnggota) }}</p>
              </div>
              <div class="bg-blue-50 border border-blue-100 p-4 rounded-lg shadow-sm">
                <p class="text-xs text-blue-600 font-bold uppercase tracking-wider mb-1">Total Belanja Anggota</p>
                <p class="text-lg font-black text-blue-800">{{ formatRupiah(totalPembelianSeluruhAnggota) }}</p>
              </div>
              <div class="bg-indigo-50 border border-indigo-100 p-4 rounded-lg shadow-sm">
                <p class="text-xs text-indigo-600 font-bold uppercase tracking-wider mb-1">Alokasi Jasa Belanja</p>
                <p class="text-lg font-black text-indigo-800">{{ formatRupiah(totalJasaBelanjaSeluruhAnggota) }}</p>
              </div>
              <div class="bg-green-50 border border-green-100 p-4 rounded-lg shadow-sm">
                <p class="text-xs text-green-600 font-bold uppercase tracking-wider mb-1">SHU Dibagikan ({{ simulasiAnggota.length }} Org)</p>
                <p class="text-lg font-black text-green-800">{{ formatRupiah(totalSHUDibagikan) }}</p>
              </div>
            </div>
          </div>
          
          <div class="overflow-auto max-h-[500px]">
            <table class="w-full text-left text-sm text-slate-600">
              <thead class="bg-slate-100 text-slate-700 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-3 w-12 text-center">No</th>
                  <th class="px-4 py-3">Nama Anggota</th>
                  <th class="px-4 py-3">Pangkat &amp; Jenis</th>
                  <th class="px-4 py-3 text-right">Data Simpanan</th>
                  <th class="px-4 py-3 text-right border-r border-slate-200">Data Belanja</th>
                  <th class="px-4 py-3 text-right bg-blue-50/50">Jasa Simpanan</th>
                  <th class="px-4 py-3 text-right bg-blue-50/50">Jasa Belanjaan</th>
                  <th class="px-4 py-3 text-right bg-blue-50/50 border-r border-slate-200">Jasa Bagi Rata</th>
                  <th class="px-4 py-3 text-right bg-green-50 text-green-700">Total SHU</th>
                  <th class="px-4 py-3 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingSHU">
                  <td colspan="10" class="px-4 py-10 text-center text-slate-400">Menghitung alokasi SHU...</td>
                </tr>
                <tr v-else-if="filteredSimulasiAnggota.length === 0">
                  <td colspan="10" class="px-4 py-10 text-center text-slate-400">Tidak ada data anggota yang cocok.</td>
                </tr>
                <tr v-else v-for="(anggota, index) in filteredSimulasiAnggota" :key="anggota.nrp" class="border-b border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-3 text-center text-slate-400 font-bold">{{ index + 1 }}</td>
                  <td class="px-4 py-3 font-medium text-slate-800">
                    <div>{{ anggota.nama }}</div>
                    <div class="text-[10px] text-slate-400">NRP: {{ anggota.nrp }}</div>
                  </td>
                  <td class="px-4 py-3 text-xs">
                    <div class="font-medium text-slate-700">{{ anggota.pangkat }}</div>
                    <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">{{ anggota.jenis_anggota }}</span>
                  </td>
                  <td class="px-4 py-3 text-right text-slate-500 text-xs">{{ formatRupiah(anggota.simpanan) }}</td>
                  <td class="px-4 py-3 text-right text-slate-600 text-xs border-r border-slate-100 font-semibold">{{ formatRupiah(anggota.belanja) }}</td>
                  
                  <td class="px-4 py-3 text-right font-semibold text-blue-600">{{ formatRupiah(anggota.shu_simpanan) }}</td>
                  <td class="px-4 py-3 text-right font-semibold text-blue-600">{{ formatRupiah(anggota.shu_belanja) }}</td>
                  <td class="px-4 py-3 text-right font-semibold text-blue-600 border-r border-slate-100">{{ formatRupiah(anggota.shu_bagirata) }}</td>
                  
                  <td class="px-4 py-3 text-right font-bold text-green-700 bg-green-50/30 text-[15px]">
                    <div>{{ formatRupiah(anggota.total_diterima) }}</div>
                    <div class="text-[10px] text-slate-400 font-normal">{{ anggota.persentase_shu }}%</div>
                  </td>
                  <td class="px-4 py-3 text-center">
                    <button @click="bukaDetailBelanjaNRP(anggota.nrp, tahunSHU)" class="text-xs font-bold text-blue-600 hover:underline">
                      Riwayat
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

      </div>

      <!-- ==============================================
           TAB: REKONSILIASI KAS
           ============================================== -->
      <div v-if="activeTab === 'Rekonsiliasi Kas'" class="flex-1 flex flex-col">
        <RekonsiliasiKas :embedded="true" />
      </div>

      <!-- ==============================================
           TAB: RIWAYAT BELANJA ANGGOTA (NRP)
           ============================================== -->
      <div v-if="activeTab === 'Riwayat Belanja Anggota'" class="max-w-6xl mx-auto flex flex-col gap-6 w-full">
        <div class="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex flex-wrap justify-between items-end gap-4">
          <div class="flex flex-wrap gap-3 items-end flex-1">
            <div class="min-w-[220px] flex-1">
              <label class="block text-xs font-semibold text-slate-600 mb-1">Cari NRP / Nama Anggota</label>
              <input type="text" v-model="searchNRP" placeholder="Ketik NRP, NIP, atau Nama anggota..." class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-blue-600">
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Jenis Anggota</label>
              <select v-model="filterJenisBelanja" @change="fetchRiwayatBelanjaAnggota" class="border border-slate-300 px-3 py-2 rounded-md text-sm bg-white">
                <option value="Semua">Semua</option>
                <option value="Militer">Militer</option>
                <option value="PNS">PNS</option>
                <option value="PPPK">PPPK</option>
              </select>
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Periode Tahun</label>
              <select v-model="filterTahunBelanja" @change="fetchRiwayatBelanjaAnggota" class="border border-slate-300 px-3 py-2 rounded-md text-sm bg-white">
                <option value="">Semua Periode</option>
                <option value="2024">2024</option>
                <option value="2025">2025</option>
                <option value="2026">2026</option>
                <option value="2027">2027</option>
              </select>
            </div>
            <button @click="fetchRiwayatBelanjaAnggota" class="bg-blue-600 hover:bg-blue-700 text-white font-bold px-4 py-2 rounded-md text-sm h-[38px]">
              Muat Ulang
            </button>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <button @click="bukaCetakPDF('RiwayatBelanja')" :disabled="filteredRiwayatBelanja.length === 0" class="bg-slate-700 hover:bg-slate-800 text-white font-bold px-4 py-2 rounded-md text-sm h-[38px] disabled:opacity-50 flex items-center gap-1.5">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2V9a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" /></svg>
              Cetak PDF
            </button>
            <button @click="exportToExcel('RiwayatBelanja')" :disabled="filteredRiwayatBelanja.length === 0" class="bg-green-600 hover:bg-green-700 text-white font-bold px-4 py-2 rounded-md text-sm h-[38px] disabled:opacity-50">
              Export Excel
            </button>
          </div>
        </div>

        <div v-if="errorRiwayatBelanja" class="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {{ errorRiwayatBelanja }}
        </div>

        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase text-slate-400">Anggota Aktif</p>
            <p class="text-xl font-black text-slate-800 mt-1">{{ ringkasanBelanjaAnggota.total_anggota_aktif }} Org</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase text-slate-400">Total Simpanan</p>
            <p class="text-xl font-black text-slate-800 mt-1">{{ formatRupiah(ringkasanBelanjaAnggota.total_simpanan_anggota) }}</p>
          </div>
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase text-slate-400">Total Akumulasi Belanja</p>
            <p class="text-xl font-black text-blue-700 mt-1">{{ formatRupiah(ringkasanBelanjaAnggota.total_belanja_anggota) }}</p>
            <p class="text-[11px] text-slate-500 mt-0.5">
              Swalayan: {{ formatRupiah(ringkasanBelanjaAnggota.total_belanja_swalayan) }} · Grosir: {{ formatRupiah(ringkasanBelanjaAnggota.total_belanja_grosir) }}
            </p>
          </div>
          <div class="bg-white border border-slate-200 rounded-xl p-4 shadow-sm">
            <p class="text-[11px] font-bold uppercase text-slate-400">Voucher Terpakai</p>
            <p class="text-xl font-black text-indigo-700 mt-1">{{ formatRupiah(ringkasanBelanjaAnggota.total_voucher_terpakai) }}</p>
            <p class="text-[11px] text-slate-500 mt-0.5">{{ ringkasanBelanjaAnggota.total_transaksi }} transaksi anggota</p>
          </div>
        </div>

        <div class="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
          <div class="overflow-auto max-h-[520px]">
            <table class="w-full text-left text-xs text-slate-600">
              <thead class="bg-slate-100 text-slate-700 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200 sticky top-0 z-10">
                <tr>
                  <th class="px-4 py-3">NRP / Nama Anggota</th>
                  <th class="px-4 py-3">Jenis</th>
                  <th class="px-4 py-3 text-right">Simpanan</th>
                  <th class="px-4 py-3 text-right">Swalayan</th>
                  <th class="px-4 py-3 text-right">Grosir</th>
                  <th class="px-4 py-3 text-right">Total Belanja</th>
                  <th class="px-4 py-3 text-right">Voucher</th>
                  <th class="px-4 py-3 text-center">Jml Trx</th>
                  <th class="px-4 py-3 text-center">Detail</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingRiwayatBelanja">
                  <td colspan="9" class="px-4 py-10 text-center text-slate-400">Memuat riwayat belanja anggota...</td>
                </tr>
                <tr v-else-if="filteredRiwayatBelanja.length === 0">
                  <td colspan="9" class="px-4 py-10 text-center text-slate-400">Tidak ada data riwayat belanja anggota.</td>
                </tr>
                <tr v-else v-for="row in filteredRiwayatBelanja" :key="row.nrp" class="border-b border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-3">
                    <div class="font-bold text-slate-800">{{ row.nama }}</div>
                    <div class="text-[11px] text-slate-400">NRP: {{ row.nrp }} · {{ row.pangkat }}</div>
                  </td>
                  <td class="px-4 py-3">
                    <span class="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">{{ row.jenis_anggota }}</span>
                  </td>
                  <td class="px-4 py-3 text-right">{{ formatRupiah(row.simpanan) }}</td>
                  <td class="px-4 py-3 text-right">{{ formatRupiah(row.belanja_swalayan) }}</td>
                  <td class="px-4 py-3 text-right">{{ formatRupiah(row.belanja_grosir) }}</td>
                  <td class="px-4 py-3 text-right font-bold text-blue-700">{{ formatRupiah(row.total_belanja) }}</td>
                  <td class="px-4 py-3 text-right text-indigo-600">{{ formatRupiah(row.total_voucher_terpakai) }}</td>
                  <td class="px-4 py-3 text-center font-bold">{{ row.jumlah_transaksi }}</td>
                  <td class="px-4 py-3 text-center">
                    <button @click="bukaDetailBelanjaNRP(row.nrp)" class="bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold px-2.5 py-1 rounded text-[11px]">
                      Lihat Nota
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

    </div>

    <!-- MODAL DETAIL RIWAYAT BELANJA ANGGOTA -->
    <div v-if="isDetailBelanjaModalOpen" class="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-2xl rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
        <div class="px-6 py-4 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
          <div>
            <h3 class="font-bold text-lg text-slate-800">Detail Riwayat Belanja Anggota</h3>
            <p v-if="detailBelanjaMember" class="text-xs text-slate-500">{{ detailBelanjaMember.nama }} (NRP: {{ detailBelanjaMember.nrp }})</p>
          </div>
          <button @click="isDetailBelanjaModalOpen = false" class="text-slate-400 hover:text-slate-600">✕</button>
        </div>

        <div class="p-6 overflow-y-auto flex-1 flex flex-col gap-4">
          <div v-if="isLoadingDetailBelanja" class="py-12 text-center text-slate-400 text-sm">Memuat transaksi anggota...</div>
          <template v-else>
            <div v-if="detailBelanjaMember" class="grid grid-cols-3 gap-3 bg-slate-50 p-4 rounded-lg border border-slate-200 text-xs">
              <div><span class="text-slate-500 block">Saldo Simpanan</span><b class="text-sm text-slate-800">{{ formatRupiah(detailBelanjaMember.simpanan) }}</b></div>
              <div><span class="text-slate-500 block">Total Belanja</span><b class="text-sm text-blue-700">{{ formatRupiah(detailBelanjaMember.total_belanja) }}</b></div>
              <div><span class="text-slate-500 block">Voucher Terpakai</span><b class="text-sm text-indigo-700">{{ formatRupiah(detailBelanjaMember.total_voucher_terpakai) }}</b></div>
            </div>

            <div class="border border-slate-200 rounded-lg overflow-hidden">
              <table class="w-full text-left text-xs text-slate-600">
                <thead class="bg-slate-100 uppercase font-bold text-[10px]">
                  <tr>
                    <th class="px-4 py-2">Nota</th>
                    <th class="px-4 py-2">Waktu</th>
                    <th class="px-4 py-2">Unit / Metode</th>
                    <th class="px-4 py-2 text-right">Voucher</th>
                    <th class="px-4 py-2 text-right">Total Bayar</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="detailBelanjaTransaksi.length === 0">
                    <td colspan="5" class="px-4 py-8 text-center text-slate-400">Belum ada transaksi tercatat pada periode ini.</td>
                  </tr>
                  <tr v-else v-for="t in detailBelanjaTransaksi" :key="t.id_transaksi" class="border-t border-slate-100">
                    <td class="px-4 py-2 font-bold text-slate-800">#TRX-{{ t.id_transaksi }}</td>
                    <td class="px-4 py-2">{{ formatDate(t.waktu_transaksi) }}</td>
                    <td class="px-4 py-2">{{ t.jenis_transaksi }} · {{ t.metode_pembayaran }}</td>
                    <td class="px-4 py-2 text-right text-indigo-600">{{ formatRupiah(t.dibayar_voucher) }}</td>
                    <td class="px-4 py-2 text-right font-bold text-slate-800">{{ formatRupiah(t.total_bayar) }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
        </div>

        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button @click="isDetailBelanjaModalOpen = false" class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md">Tutup</button>
        </div>
      </div>
    </div>

    <!-- MODAL PRATINJAU CETAK PDF RESMI (US-16) -->
    <LaporanPrintModal
      :is-open="isPrintReportOpen"
      :title="printReportConfig.title"
      :subtitle="printReportConfig.subtitle"
      :periode="printReportConfig.periode"
      :summary-cards="printReportConfig.summaryCards"
      :columns="printReportConfig.columns"
      :rows="printReportConfig.rows"
      :total-row="printReportConfig.totalRow"
      @close="isPrintReportOpen = false"
    />

    <!-- MODAL RIWAYAT AUDIT VOID (US-11) -->
    <div v-if="isVoidLogModalOpen" class="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-4xl rounded-xl shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
        <div class="px-6 py-4 border-b border-slate-200 bg-red-50 flex justify-between items-center">
          <div>
            <h3 class="font-bold text-lg text-red-800">Riwayat Audit Void (Item Keranjang &amp; Transaksi)</h3>
            <p class="text-xs text-red-600">Catatan seluruh pembatalan yang telah diotorisasi dengan PIN Supervisor.</p>
          </div>
          <button @click="isVoidLogModalOpen = false" class="text-red-400 hover:text-red-600">✕</button>
        </div>

        <div class="p-6 overflow-y-auto flex-1">
          <div v-if="voidLogsError" class="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
            {{ voidLogsError }}
          </div>
          <div v-else class="border border-slate-200 rounded-lg overflow-x-auto">
            <table class="w-full text-left text-xs text-slate-600">
              <thead class="bg-slate-100 uppercase font-bold text-[10px] text-slate-700">
                <tr>
                  <th class="px-4 py-2.5">Waktu</th>
                  <th class="px-4 py-2.5">Jenis / Ref</th>
                  <th class="px-4 py-2.5">Barang</th>
                  <th class="px-4 py-2.5">Kasir</th>
                  <th class="px-4 py-2.5">Otorisator</th>
                  <th class="px-4 py-2.5">Alasan</th>
                  <th class="px-4 py-2.5 text-right">Nominal Batal</th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="isLoadingVoidLogs">
                  <td colspan="7" class="px-4 py-8 text-center text-slate-400">Memuat riwayat void...</td>
                </tr>
                <tr v-else-if="voidLogs.length === 0">
                  <td colspan="7" class="px-4 py-8 text-center text-slate-400">Belum ada catatan void.</td>
                </tr>
                <tr v-else v-for="log in voidLogs" :key="log.id_void" class="border-t border-slate-100 hover:bg-slate-50">
                  <td class="px-4 py-2.5 whitespace-nowrap">{{ formatDate(log.timestamp) }}</td>
                  <td class="px-4 py-2.5 whitespace-nowrap">
                    <span v-if="log.id_transaksi" class="px-2 py-0.5 rounded bg-red-100 text-red-700 font-bold text-[10px]">
                      #TRX-{{ log.id_transaksi }}
                    </span>
                    <span v-else class="px-2 py-0.5 rounded bg-amber-100 text-amber-700 font-bold text-[10px]">
                      Item Keranjang
                    </span>
                  </td>
                  <td class="px-4 py-2.5 font-semibold text-slate-800">{{ log.nama_barang || '-' }}</td>
                  <td class="px-4 py-2.5">{{ log.nama_kasir || log.username_kasir || '-' }}</td>
                  <td class="px-4 py-2.5 font-semibold text-blue-700">{{ log.nama_otorisator || log.username_otorisator || '-' }}</td>
                  <td class="px-4 py-2.5">{{ log.alasan }}</td>
                  <td class="px-4 py-2.5 text-right font-bold text-red-600 whitespace-nowrap">{{ formatRupiah(log.nominal_batal) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button @click="isVoidLogModalOpen = false" class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md">
            Tutup
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL VOID TRANSAKSI -->
    <div v-if="isVoidModalOpen" class="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
      <div class="bg-white w-full max-w-md rounded-xl shadow-xl flex flex-col overflow-hidden">
        <div class="px-6 py-4 border-b border-slate-200 bg-red-50 flex justify-between items-center">
          <h3 class="font-bold text-lg text-red-700">Konfirmasi Void Transaksi</h3>
          <button @click="tutupModalVoid" class="text-red-400 hover:text-red-600"><svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12" /></svg></button>
        </div>
        
        <div class="p-6 flex flex-col gap-4">
          <div class="bg-slate-50 p-3 rounded text-sm text-slate-700 border border-slate-200 mb-1">
            Anda akan membatalkan Transaksi <b>#TRX-{{ transaksiToVoid?.id_transaksi }}</b> senilai <b>{{ formatRupiah(transaksiToVoid?.total_bayar) }}</b>. Stok barang akan dikembalikan dan jurnal akuntansi pembalik akan dicatat. Tindakan ini memerlukan otorisasi Supervisor/Admin.
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">Alasan Pembatalan <span class="text-red-500">*</span></label>
            <input type="text" v-model="voidAlasan" placeholder="Contoh: Kesalahan input transaksi" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-red-500">
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-600 mb-1">PIN Supervisor / Admin Sistem <span class="text-red-500">*</span></label>
            <input type="password" v-model="voidSupervisorPin" placeholder="Masukkan PIN supervisor" class="w-full border border-slate-300 px-3 py-2 rounded-md text-sm focus:outline-none focus:border-red-500">
          </div>
          <div v-if="voidErrorMessage" class="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded text-xs font-semibold" role="alert">
            {{ voidErrorMessage }}
          </div>
        </div>

        <div class="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-3 flex-shrink-0">
          <button @click="tutupModalVoid" class="px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-200 rounded-md">Batal</button>
          <button @click="submitVoid" :disabled="isSubmittingVoid" class="px-4 py-2 text-sm font-bold text-white bg-red-600 hover:bg-red-700 rounded-md shadow-sm disabled:opacity-50 flex gap-2 items-center">
            <span v-if="isSubmittingVoid">Memproses...</span>
            <span v-else>Void Sekarang</span>
          </button>
        </div>
      </div>
    </div>

    <!-- MODAL NOTIFIKASI SERAGAM (TC-S3-04) -->
    <div v-if="isNotifModalOpen" class="fixed inset-0 z-[75] flex items-center justify-center bg-slate-900/50 backdrop-blur-sm p-4">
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
