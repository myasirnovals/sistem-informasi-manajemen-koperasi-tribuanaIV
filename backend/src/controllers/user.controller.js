const bcrypt = require('bcrypt');
const db = require('../config/db');
const { prepareSupervisorPinForRole } = require('../utils/supervisorPin');

const VALID_USERNAME_REGEX = /^[A-Za-z0-9._-]{3,50}$/;
const HTML_TAG_PATTERN = /[<>]/;

// Get all users
const getAllUsers = async (req, res) => {
  try {
    const [users] = await db.execute(`
      SELECT p.id_pengguna, p.username, p.nama_pengguna, p.id_role, r.nama_role,
             (p.pin IS NOT NULL) AS has_pin
      FROM pengguna p 
      LEFT JOIN role r ON p.id_role = r.id_role
    `);
    res.status(200).json(users);
  } catch (error) {
    console.error('Error fetching users:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// Get user by id
const getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.execute(`
      SELECT p.id_pengguna, p.username, p.nama_pengguna, p.id_role, r.nama_role,
             (p.pin IS NOT NULL) AS has_pin
      FROM pengguna p 
      LEFT JOIN role r ON p.id_role = r.id_role 
      WHERE p.id_pengguna = ?
    `, [id]);
    const user = rows[0];

    if (!user) {
      return res.status(404).json({ message: 'Pengguna tidak ditemukan' });
    }

    res.status(200).json(user);
  } catch (error) {
    console.error('Error fetching user by id:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// Update user
const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { username, nama_pengguna, id_role, password, pin } = req.body;

    if (!username || !nama_pengguna || !id_role) {
      return res.status(400).json({ message: 'Username, nama pengguna, dan role wajib diisi' });
    }

    const cleanUsername = String(username).trim();
    const cleanNama = String(nama_pengguna).trim();

    if (!VALID_USERNAME_REGEX.test(cleanUsername)) {
      return res.status(400).json({ message: 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau hubung (3-50 karakter tanpa spasi)' });
    }
    if (!cleanNama || HTML_TAG_PATTERN.test(cleanNama)) {
      return res.status(400).json({ message: 'Nama pengguna tidak valid' });
    }
    if (password !== undefined && password !== null && String(password) !== '' && String(password).length < 6) {
      return res.status(400).json({ message: 'Password minimal 6 karakter' });
    }

    // Check if another user has the same username
    const [existingRows] = await db.execute('SELECT id_pengguna FROM pengguna WHERE username = ? AND id_pengguna != ?', [cleanUsername, id]);
    if (existingRows.length > 0) {
      return res.status(400).json({ message: 'Username sudah digunakan oleh pengguna lain' });
    }

    const setClauses = ['username = ?', 'nama_pengguna = ?', 'id_role = ?'];
    const params = [cleanUsername, cleanNama, id_role];

    if (password) {
      const hashedPassword = await bcrypt.hash(password, 10);
      setClauses.push('password = ?');
      params.push(hashedPassword);
    }

    if (pin !== undefined && pin !== null && String(pin).trim() !== '') {
      const pinCheck = await prepareSupervisorPinForRole(db, id_role, pin);
      if (!pinCheck.valid) {
        return res.status(400).json({ message: pinCheck.message });
      }
      setClauses.push('pin = ?');
      params.push(pinCheck.hashedPin);
    }

    params.push(id);
    const [result] = await db.execute(
      `UPDATE pengguna SET ${setClauses.join(', ')} WHERE id_pengguna = ?`,
      params
    );

    if (result.affectedRows === 0) return res.status(404).json({ message: 'Pengguna tidak ditemukan' });

    res.status(200).json({ message: 'Pengguna berhasil diperbarui' });
  } catch (error) {
    console.error('Error updating user:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

/**
 * Set, update, or clear a supervisor's dedicated PIN.
 * Only allowed for users with Admin Sistem or Supervisor role.
 */
const updateSupervisorPin = async (req, res) => {
  try {
    const { id } = req.params;
    const { pin } = req.body;

    const [rows] = await db.execute(
      'SELECT id_pengguna, id_role FROM pengguna WHERE id_pengguna = ?',
      [id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Pengguna tidak ditemukan' });
    }

    let hashedPin = null;
    if (pin !== null && pin !== undefined && String(pin).trim() !== '') {
      const pinCheck = await prepareSupervisorPinForRole(db, rows[0].id_role, pin);
      if (!pinCheck.valid) {
        return res.status(400).json({ message: pinCheck.message });
      }
      hashedPin = pinCheck.hashedPin;
    }

    await db.execute('UPDATE pengguna SET pin = ? WHERE id_pengguna = ?', [hashedPin, id]);

    res.status(200).json({
      message: hashedPin ? 'PIN supervisor berhasil disimpan' : 'PIN supervisor berhasil dihapus',
      has_pin: Boolean(hashedPin)
    });
  } catch (error) {
    console.error('Error updating supervisor PIN:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// Delete user
const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    // Optional: Prevent admin from deleting themselves
    if (req.user && req.user.id_pengguna == id) {
      return res.status(400).json({ message: 'Tidak dapat menghapus akun Anda sendiri' });
    }

    const [result] = await db.execute('DELETE FROM pengguna WHERE id_pengguna = ?', [id]);

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Pengguna tidak ditemukan' });
    }

    res.status(200).json({ message: 'Pengguna berhasil dihapus' });
  } catch (error) {
    // If user has related transactions, this will fail due to foreign key constraints
    console.error('Error deleting user:', error);
    if (error.code === 'ER_ROW_IS_REFERENCED_2') {
      return res.status(400).json({ message: 'Pengguna tidak dapat dihapus karena masih memiliki riwayat transaksi terkait.' });
    }
    res.status(500).json({ message: 'Gagal menghapus pengguna. Pastikan pengguna tidak memiliki riwayat transaksi terkait.' });
  }
};

module.exports = {
  getAllUsers,
  getUserById,
  updateUser,
  updateSupervisorPin,
  deleteUser
};
