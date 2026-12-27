export const VALID_STOK_LOKASI = ['Gudang', 'Swalayan', 'Grosir'];
export const VALID_RUSAK_JENIS = ['Barang Rusak', 'Kedaluwarsa'];

/**
 * Return current stock count for a given item and location.
 * @param {object|null} item
 * @param {string} lokasi
 * @returns {number}
 */
export function getStockForLocation(item, lokasi) {
  if (!item) return 0;
  if (lokasi === 'Gudang') return Number(item.stok_gudang || 0);
  if (lokasi === 'Swalayan') return Number(item.stok_swalayan || 0);
  if (lokasi === 'Grosir') return Number(item.stok_grosir || 0);
  return 0;
}

/**
 * Compute low-stock early warning metadata for an item (stok <= stok_minimal).
 * @param {object} item
 * @returns {{ isLow: boolean, isEmpty: boolean, status: 'Aman'|'Menipis'|'Habis', lokasiMenipis: string[], minStock: number, lowestStock: number }}
 */
export function getItemLowStockStatus(item = {}) {
  const minStock = Number(item.stok_minimal ?? item.min ?? 10);
  const gudang = Number(item.stok_gudang ?? 0);
  const swalayan = Number(item.stok_swalayan ?? 0);
  const grosir = Number(item.stok_grosir ?? 0);

  const lokasiMenipis = [];
  if (gudang <= minStock) lokasiMenipis.push('Gudang');
  if (swalayan <= minStock) lokasiMenipis.push('Swalayan');
  if (grosir <= minStock) lokasiMenipis.push('Grosir');

  const lowestStock = Math.min(gudang, swalayan, grosir);
  const isLow = lokasiMenipis.length > 0;
  const isEmpty = gudang <= 0 || swalayan <= 0 || grosir <= 0;
  const status = !isLow ? 'Aman' : (isEmpty ? 'Habis' : 'Menipis');

  return {
    isLow,
    isEmpty,
    status,
    lokasiMenipis,
    minStock,
    lowestStock,
  };
}

/**
 * Validate Stock Opname form payload before calling POST /api/barang/opname.
 * @param {{ id_barang?: number|string, lokasi?: string, stok_fisik?: number|string, alasan?: string }} input
 * @returns {{ valid: boolean, message?: string, payload?: object }}
 */
export function validateStockOpnameInput({ id_barang, lokasi, stok_fisik, alasan } = {}) {
  const barangId = Number(id_barang);
  const cleanLokasi = String(lokasi ?? '').trim();
  const cleanAlasan = String(alasan ?? '').trim();

  if (!Number.isInteger(barangId) || barangId <= 0) {
    return { valid: false, message: 'Pilih barang yang akan di-opname terlebih dahulu.' };
  }
  if (!VALID_STOK_LOKASI.includes(cleanLokasi)) {
    return { valid: false, message: 'Lokasi stok wajib Gudang, Swalayan, atau Grosir.' };
  }
  if (stok_fisik === '' || stok_fisik === null || stok_fisik === undefined) {
    return { valid: false, message: 'Stok fisik hasil penghitungan wajib diisi.' };
  }
  const fisikNum = Number(stok_fisik);
  if (!Number.isInteger(fisikNum) || fisikNum < 0) {
    return { valid: false, message: 'Stok fisik harus berupa bilangan bulat >= 0.' };
  }
  if (!cleanAlasan) {
    return { valid: false, message: 'Alasan atau catatan koreksi Stock Opname wajib diisi.' };
  }

  return {
    valid: true,
    payload: {
      id_barang: barangId,
      lokasi: cleanLokasi,
      stok_fisik: fisikNum,
      alasan: cleanAlasan,
    },
  };
}

/**
 * Validate damaged/expired write-off form payload before calling POST /api/barang/rusak.
 * @param {{ id_barang?: number|string, lokasi?: string, jumlah?: number|string, jenis?: string, alasan?: string, tanggal_kedaluwarsa?: string, currentStock?: number }} input
 * @returns {{ valid: boolean, message?: string, payload?: object }}
 */
export function validateBarangRusakInput({
  id_barang,
  lokasi,
  jumlah,
  jenis = 'Barang Rusak',
  alasan,
  tanggal_kedaluwarsa = '',
  currentStock = null,
} = {}) {
  const barangId = Number(id_barang);
  const cleanLokasi = String(lokasi ?? '').trim();
  const cleanJenis = String(jenis ?? '').trim();
  const cleanAlasan = String(alasan ?? '').trim();
  const cleanExp = String(tanggal_kedaluwarsa ?? '').trim();

  if (!Number.isInteger(barangId) || barangId <= 0) {
    return { valid: false, message: 'Pilih barang terlebih dahulu.' };
  }
  if (!VALID_STOK_LOKASI.includes(cleanLokasi)) {
    return { valid: false, message: 'Lokasi stok wajib Gudang, Swalayan, atau Grosir.' };
  }
  if (!VALID_RUSAK_JENIS.includes(cleanJenis)) {
    return { valid: false, message: 'Jenis pencatatan wajib Barang Rusak atau Kedaluwarsa.' };
  }
  const qtyNum = Number(jumlah);
  if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
    return { valid: false, message: 'Jumlah barang rusak/kedaluwarsa harus bilangan bulat lebih dari 0.' };
  }
  if (currentStock !== null && currentStock !== undefined && qtyNum > Number(currentStock)) {
    return {
      valid: false,
      message: `Jumlah (${qtyNum}) melebihi stok ${cleanLokasi} saat ini (${currentStock}).`,
    };
  }
  if (!cleanAlasan) {
    return { valid: false, message: 'Alasan pencatatan barang rusak/kedaluwarsa wajib diisi.' };
  }
  if (cleanExp && !/^\d{4}-\d{2}-\d{2}$/.test(cleanExp)) {
    return { valid: false, message: 'Format tanggal kedaluwarsa harus YYYY-MM-DD.' };
  }

  return {
    valid: true,
    payload: {
      id_barang: barangId,
      lokasi: cleanLokasi,
      jumlah: qtyNum,
      jenis: cleanJenis,
      alasan: cleanAlasan,
      tanggal_kedaluwarsa: cleanExp || null,
    },
  };
}
