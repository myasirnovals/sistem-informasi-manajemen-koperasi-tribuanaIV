const bcrypt = require('bcrypt');

const SUPERVISOR_ROLES = ['admin sistem', 'supervisor'];
const BCRYPT_ROUNDS = 10;

/**
 * Check whether a role name is eligible for supervisor void authorization.
 * @param {string} roleName
 * @returns {boolean}
 */
function isSupervisorRoleName(roleName) {
  return Boolean(roleName && SUPERVISOR_ROLES.includes(String(roleName).trim().toLowerCase()));
}

/**
 * Validate raw PIN format (4-20 non-whitespace characters) and return its bcrypt hash.
 * @param {string|number} rawPin
 * @returns {Promise<{ valid: boolean, hashedPin?: string, message?: string }>}
 */
async function validateAndHashPin(rawPin) {
  if (rawPin === undefined || rawPin === null) {
    return { valid: false, message: 'PIN supervisor wajib diisi' };
  }
  const pinStr = String(rawPin).trim();
  if (pinStr.length < 4 || pinStr.length > 20 || /\s/.test(pinStr)) {
    return {
      valid: false,
      message: 'PIN supervisor harus 4 hingga 20 karakter tanpa spasi'
    };
  }
  const hashedPin = await bcrypt.hash(pinStr, BCRYPT_ROUNDS);
  return { valid: true, hashedPin };
}

/**
 * Fetch role name by id_role and validate supervisor PIN eligibility.
 * @param {object} executor - MySQL connection or pool
 * @param {number|string} idRole
 * @param {string|number} rawPin
 * @returns {Promise<{ valid: boolean, hashedPin?: string, message?: string }>}
 */
async function prepareSupervisorPinForRole(executor, idRole, rawPin) {
  const [roles] = await executor.execute(
    'SELECT nama_role FROM role WHERE id_role = ?',
    [idRole]
  );
  if (roles.length === 0) {
    return { valid: false, message: 'Role tidak ditemukan' };
  }
  if (!isSupervisorRoleName(roles[0].nama_role)) {
    return {
      valid: false,
      message: 'PIN supervisor hanya dapat diatur untuk role Admin Sistem atau Supervisor'
    };
  }
  return validateAndHashPin(rawPin);
}

/**
 * Verify a supervisor PIN against active Admin Sistem / Supervisor accounts.
 * Supports optional username or id_supervisor filter; otherwise checks all eligible supervisors.
 * @param {object} params
 * @param {object} params.executor - MySQL connection or pool
 * @param {string|number} params.pin - Plaintext PIN entered in modal
 * @param {string} [params.username] - Optional supervisor username
 * @param {number|string} [params.id_supervisor] - Optional supervisor id_pengguna
 * @returns {Promise<{ valid: boolean, status?: number, message?: string, supervisor?: object }>}
 */
async function verifySupervisorPin({ executor, pin, username, id_supervisor }) {
  if (pin === undefined || pin === null || String(pin).trim() === '') {
    return { valid: false, status: 400, message: 'PIN supervisor wajib diisi' };
  }

  const pinInput = String(pin).trim();
  const conditions = [
    "LOWER(r.nama_role) IN ('admin sistem', 'supervisor')",
    'p.pin IS NOT NULL'
  ];
  const params = [];

  if (id_supervisor !== undefined && id_supervisor !== null && id_supervisor !== '') {
    conditions.push('p.id_pengguna = ?');
    params.push(id_supervisor);
  }
  if (username !== undefined && username !== null && String(username).trim() !== '') {
    conditions.push('p.username = ?');
    params.push(String(username).trim());
  }

  const [supervisors] = await executor.execute(
    `SELECT p.id_pengguna, p.username, p.nama_pengguna, p.pin, r.nama_role
     FROM pengguna p
     INNER JOIN role r ON p.id_role = r.id_role
     WHERE ${conditions.join(' AND ')}`,
    params
  );

  if (supervisors.length === 0) {
    return {
      valid: false,
      status: 403,
      message: 'Supervisor dengan PIN aktif tidak ditemukan'
    };
  }

  for (const sup of supervisors) {
    const matched = await bcrypt.compare(pinInput, sup.pin);
    if (matched) {
      return {
        valid: true,
        supervisor: {
          id_pengguna: sup.id_pengguna,
          username: sup.username,
          nama_pengguna: sup.nama_pengguna,
          nama_role: sup.nama_role,
          hashedPin: sup.pin
        }
      };
    }
  }

  return {
    valid: false,
    status: 403,
    message: 'PIN supervisor tidak valid'
  };
}

module.exports = {
  SUPERVISOR_ROLES,
  isSupervisorRoleName,
  validateAndHashPin,
  prepareSupervisorPinForRole,
  verifySupervisorPin
};
