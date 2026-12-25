export const LOKET_BULAN_NAMES = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

/**
 * Filter months that are still available ("Tersimpan") for physical voucher claim.
 * @param {Array<{ bulan: number, status: string }>} daftarBulan
 * @returns {number[]}
 */
export function getClaimableMonths(daftarBulan = []) {
  if (!Array.isArray(daftarBulan)) return [];
  return daftarBulan
    .filter((item) => item && item.status !== 'Sudah Diambil')
    .map((item) => Number(item.bulan))
    .filter((b) => Number.isInteger(b) && b >= 1 && b <= 12)
    .sort((a, b) => a - b);
}

/**
 * Compute total nominal for selected months.
 * @param {number[]} selectedMonths
 * @param {number} nominalPerBulan
 * @returns {number}
 */
export function calculateSelectedVoucherTotal(selectedMonths = [], nominalPerBulan = 100000) {
  if (!Array.isArray(selectedMonths)) return 0;
  const unique = new Set(
    selectedMonths.map(Number).filter((b) => Number.isInteger(b) && b >= 1 && b <= 12)
  );
  const perMonth = Number(nominalPerBulan) > 0 ? Number(nominalPerBulan) : 100000;
  return unique.size * perMonth;
}

/**
 * Validate and build payload for POST /api/voucher/loket/klaim.
 * @param {{ nrp?: string, tahun?: number|string, bulanList?: number[], keterangan?: string }} input
 * @returns {{ valid: boolean, message?: string, payload?: object }}
 */
export function buildKlaimVoucherPayload({ nrp, tahun, bulanList, keterangan } = {}) {
  const cleanNrp = String(nrp ?? '').trim();
  if (!cleanNrp) {
    return { valid: false, message: 'Pilih anggota terlebih dahulu sebelum mencatat klaim voucher.' };
  }

  const parsedTahun = Number(tahun);
  if (!Number.isInteger(parsedTahun) || parsedTahun < 2000 || parsedTahun > 2100) {
    return { valid: false, message: 'Tahun loket voucher tidak valid.' };
  }

  if (!Array.isArray(bulanList) || bulanList.length === 0) {
    return { valid: false, message: 'Pilih minimal 1 bulan yang belum diambil.' };
  }

  const uniqueMonths = Array.from(
    new Set(bulanList.map(Number).filter((b) => Number.isInteger(b) && b >= 1 && b <= 12))
  ).sort((a, b) => a - b);

  if (uniqueMonths.length === 0) {
    return { valid: false, message: 'Daftar bulan klaim harus berada di antara 1 sampai 12.' };
  }

  const cleanKet = String(keterangan ?? '').trim();
  return {
    valid: true,
    payload: {
      nrp: cleanNrp,
      tahun: parsedTahun,
      bulan_list: uniqueMonths,
      keterangan: cleanKet || null,
    },
  };
}
