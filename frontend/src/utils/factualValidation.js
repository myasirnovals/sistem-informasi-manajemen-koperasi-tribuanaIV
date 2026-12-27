const HTML_TAG_PATTERN = /[<>]/;
const ALLOWED_KONTAK_CHARS = /^[0-9\s\-()]+$/;
const DOMESTIC_PHONE_REGEX = /^0[0-9]{9,12}$/;
const VALID_NRP_REGEX = /^[A-Za-z0-9._-]{3,50}$/;
const VALID_USERNAME_REGEX = /^[A-Za-z0-9._-]{3,50}$/;
export const VALID_JENIS_ANGGOTA = ['Militer', 'PNS', 'PPPK'];

/**
 * Validate Supplier form fields matching backend factual rules (#39).
 * Accepts Indonesian domestic phone numbers (10-13 digits starting with 0) when provided.
 */
export function validateSupplierForm({ nama_supplier, kontak, alamat } = {}) {
  const cleanNama = String(nama_supplier ?? '').trim();
  if (!cleanNama) {
    return { valid: false, message: 'Nama supplier wajib diisi.' };
  }
  if (cleanNama.length > 150) {
    return { valid: false, message: 'Nama supplier maksimal 150 karakter.' };
  }
  if (HTML_TAG_PATTERN.test(cleanNama)) {
    return { valid: false, message: 'Nama supplier tidak boleh mengandung tag HTML atau skrip.' };
  }

  const cleanKontakRaw = String(kontak ?? '').trim();
  let normalizedKontak = '';
  if (cleanKontakRaw) {
    if (HTML_TAG_PATTERN.test(cleanKontakRaw)) {
      return { valid: false, message: 'Kontak supplier tidak boleh mengandung tag HTML atau skrip.' };
    }
    if (!ALLOWED_KONTAK_CHARS.test(cleanKontakRaw)) {
      return { valid: false, message: 'Nomor telepon supplier hanya boleh berisi angka, spasi, atau tanda hubung.' };
    }
    normalizedKontak = cleanKontakRaw.replace(/[\s\-()]/g, '');
    if (!DOMESTIC_PHONE_REGEX.test(normalizedKontak)) {
      return {
        valid: false,
        message: 'Nomor telepon supplier harus format domestik Indonesia (10–13 digit diawali angka 0).',
      };
    }
  }

  const cleanAlamat = String(alamat ?? '').trim();
  if (cleanAlamat && HTML_TAG_PATTERN.test(cleanAlamat)) {
    return { valid: false, message: 'Alamat supplier tidak boleh mengandung tag HTML atau skrip.' };
  }

  return {
    valid: true,
    data: {
      nama_supplier: cleanNama,
      kontak: normalizedKontak,
      alamat: cleanAlamat,
    },
  };
}

/**
 * Validate Anggota form fields matching backend factual rules (#39).
 */
export function validateAnggotaForm({ nrp, nama, pangkat, jenis_anggota, saldo_voucher } = {}) {
  const cleanNrp = String(nrp ?? '').trim();
  const cleanNama = String(nama ?? '').trim();
  const cleanPangkat = String(pangkat ?? '').trim();
  const cleanJenis = String(jenis_anggota ?? 'Militer').trim();

  if (!cleanNrp || !cleanNama || !cleanPangkat) {
    return { valid: false, message: 'NRP, Nama, dan Pangkat wajib diisi.' };
  }
  if (!VALID_NRP_REGEX.test(cleanNrp)) {
    return {
      valid: false,
      message: 'NRP harus terdiri dari 3–50 karakter alfanumerik yang valid (tanpa spasi/simbol ilegal).',
    };
  }
  if (HTML_TAG_PATTERN.test(cleanNama) || HTML_TAG_PATTERN.test(cleanPangkat)) {
    return { valid: false, message: 'Nama dan pangkat anggota tidak boleh mengandung karakter HTML.' };
  }
  if (!VALID_JENIS_ANGGOTA.includes(cleanJenis)) {
    return { valid: false, message: 'Jenis keanggotaan wajib dipilih: Militer, PNS, atau PPPK.' };
  }

  const saldoNum = Number(saldo_voucher ?? 0);
  if (!Number.isFinite(saldoNum) || saldoNum < 0) {
    return { valid: false, message: 'Saldo voucher tidak boleh bernilai negatif.' };
  }

  return {
    valid: true,
    data: {
      nrp: cleanNrp,
      nama: cleanNama,
      pangkat: cleanPangkat,
      jenis_anggota: cleanJenis,
      saldo_voucher: saldoNum,
    },
  };
}

/**
 * Validate Pengguna form fields matching backend factual rules (#39).
 */
export function validatePenggunaForm(
  { nama_pengguna, username, id_role, password } = {},
  { isEdit = false } = {}
) {
  const cleanNama = String(nama_pengguna ?? '').trim();
  const cleanUsername = String(username ?? '').trim();
  const rawPassword = String(password ?? '');

  if (!cleanNama || !cleanUsername || !id_role) {
    return { valid: false, message: 'Nama lengkap, username, dan peran (role) wajib diisi.' };
  }
  if (HTML_TAG_PATTERN.test(cleanNama)) {
    return { valid: false, message: 'Nama lengkap tidak boleh mengandung karakter HTML.' };
  }
  if (!VALID_USERNAME_REGEX.test(cleanUsername)) {
    return {
      valid: false,
      message: 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau hubung (3–50 karakter tanpa spasi).',
    };
  }

  if (!isEdit) {
    if (rawPassword.length < 6) {
      return { valid: false, message: 'Password minimal 6 karakter.' };
    }
  } else if (rawPassword !== '' && rawPassword.length < 6) {
    return { valid: false, message: 'Password baru minimal 6 karakter.' };
  }

  return {
    valid: true,
    data: {
      nama_pengguna: cleanNama,
      username: cleanUsername,
      id_role,
      password: rawPassword,
    },
  };
}
