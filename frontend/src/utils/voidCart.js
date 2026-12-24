export const SUPERVISOR_ROLES = ['admin sistem', 'supervisor'];

export const VOID_REASON_PRESETS = [
  'Salah scan barcode',
  'Pelanggan batal beli',
  'Salah input jumlah',
  'Barang rusak / cacat',
];

/**
 * Check whether a role name is allowed to hold and authorize a Supervisor PIN.
 * @param {string} roleName
 * @returns {boolean}
 */
export function isSupervisorEligibleRole(roleName) {
  return Boolean(roleName && SUPERVISOR_ROLES.includes(String(roleName).trim().toLowerCase()));
}

/**
 * Validate input fields before sending a cart-item void authorization request.
 * @param {{ alasan?: string, supervisorPin?: string }} input
 * @returns {{ valid: boolean, message?: string }}
 */
export function validateVoidItemInput({ alasan, supervisorPin } = {}) {
  const cleanAlasan = String(alasan ?? '').trim();
  const cleanPin = String(supervisorPin ?? '').trim();

  if (!cleanAlasan) {
    return { valid: false, message: 'Alasan pembatalan wajib diisi.' };
  }
  if (!cleanPin) {
    return { valid: false, message: 'PIN supervisor wajib diisi.' };
  }
  if (cleanPin.length < 4 || cleanPin.length > 20 || /\s/.test(cleanPin)) {
    return { valid: false, message: 'PIN supervisor harus 4 hingga 20 karakter tanpa spasi.' };
  }
  return { valid: true };
}

/**
 * Build the POST /api/transaksi/void-item request payload for a cart line item.
 * @param {object} item - Cart item object
 * @param {{ alasan: string, supervisorPin: string, username?: string }} auth
 * @returns {object}
 */
export function buildVoidItemPayload(item, { alasan, supervisorPin, username } = {}) {
  const qty = Number(item?.qty ?? item?.quantity ?? 0) || 0;
  const harga = Number(item?.harga ?? item?.harga_satuan ?? 0) || 0;
  const rawSubtotal = item?.subtotal !== undefined && item?.subtotal !== null
    ? Number(item.subtotal)
    : qty * harga;
  const nominalBatal = Number.isFinite(rawSubtotal) && rawSubtotal >= 0 ? rawSubtotal : 0;

  const payload = {
    id_barang: item?.id_barang ?? null,
    id_transaksi: null,
    alasan: String(alasan ?? '').trim(),
    supervisor_pin: String(supervisorPin ?? '').trim(),
    nominal_batal: nominalBatal,
  };

  const cleanUsername = String(username ?? '').trim();
  if (cleanUsername) {
    payload.username = cleanUsername;
  }

  return payload;
}
