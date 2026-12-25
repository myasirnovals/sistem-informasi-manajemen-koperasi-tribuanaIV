const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { getJwtSecret, getAuthCookieOptions } = require('../config/env');
const { prepareSupervisorPinForRole } = require('../utils/supervisorPin');

const login = async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({ message: 'Username dan password wajib diisi' });
    }

    const [rows] = await db.execute(`
      SELECT p.*, r.nama_role 
      FROM Pengguna p 
      LEFT JOIN Role r ON p.id_role = r.id_role 
      WHERE p.username = ?
    `, [username]);
    const user = rows[0];
    
    if (!user) {
      return res.status(401).json({ message: 'Username atau password salah' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      if (password === user.password) {
        console.warn(`User ${username} logged in with plain text password. Please update to hashed password.`);
      } else {
        return res.status(401).json({ message: 'Username atau password salah' });
      }
    }

    const token = jwt.sign(
      { id_pengguna: user.id_pengguna, id_role: user.id_role, username: user.username },
      getJwtSecret(),
      { expiresIn: process.env.JWT_EXPIRES_IN || '1d' }
    );

    const hasPin = Boolean(user.pin);
    delete user.password;
    delete user.pin;
    user.has_pin = hasPin;

    res.cookie('token', token, getAuthCookieOptions());

    res.status(200).json({
      message: 'Login successful',
      user
    });

  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

const VALID_USERNAME_REGEX = /^[A-Za-z0-9._-]{3,50}$/;

const register = async (req, res) => {
  try {
    const { username, password, nama_pengguna, id_role, pin } = req.body;

    if (!username || !password || !nama_pengguna || !id_role) {
      return res.status(400).json({ message: 'Semua kolom wajib diisi' });
    }

    const cleanUsername = String(username).trim();
    const cleanNama = String(nama_pengguna).trim();

    if (!VALID_USERNAME_REGEX.test(cleanUsername)) {
      return res.status(400).json({ message: 'Username hanya boleh berisi huruf, angka, titik, garis bawah, atau hubung (3-50 karakter tanpa spasi)' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password minimal 6 karakter' });
    }

    const [existingRows] = await db.execute('SELECT username FROM Pengguna WHERE username = ?', [cleanUsername]);
    if (existingRows.length > 0) {
      return res.status(400).json({ message: 'Username sudah terdaftar' });
    }

    let hashedPin = null;
    if (pin !== undefined && pin !== null && String(pin).trim() !== '') {
      const pinCheck = await prepareSupervisorPinForRole(db, id_role, pin);
      if (!pinCheck.valid) {
        return res.status(400).json({ message: pinCheck.message });
      }
      hashedPin = pinCheck.hashedPin;
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const [result] = await db.execute(
      'INSERT INTO Pengguna (username, password, nama_pengguna, id_role, pin) VALUES (?, ?, ?, ?, ?)',
      [cleanUsername, hashedPassword, cleanNama, id_role, hashedPin]
    );

    res.status(201).json({
      message: 'User registered successfully',
      userId: result.insertId
    });

  } catch (error) {
    console.error('Register error:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

const resetPassword = async (req, res) => {
  try {
    const { username, current_password, new_password } = req.body || {};
    const targetUsername = String(username || req.user?.username || '').trim();

    if (!targetUsername || !new_password || String(new_password).trim().length < 6) {
      return res.status(400).json({ message: 'Username dan password baru (min. 6 karakter) wajib diisi' });
    }

    const callerId = req.user?.id_pengguna;
    const callerRoleId = req.user?.id_role;
    if (!callerId || !callerRoleId) {
      return res.status(401).json({ message: 'Autentikasi diperlukan untuk mengubah password' });
    }

    const [roleRows] = await db.execute('SELECT nama_role FROM Role WHERE id_role = ?', [callerRoleId]);
    const callerRoleName = String(roleRows[0]?.nama_role || '').trim().toLowerCase();
    const isAdminSistem = callerRoleName === 'admin sistem';

    const [rows] = await db.execute('SELECT id_pengguna, username, password FROM Pengguna WHERE username = ?', [targetUsername]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Username tidak ditemukan' });
    }
    const targetUser = rows[0];

    if (!isAdminSistem) {
      if (targetUser.id_pengguna !== callerId) {
        return res.status(403).json({ message: 'Anda tidak berhak mengubah password pengguna lain' });
      }
      if (!current_password) {
        return res.status(400).json({ message: 'Password saat ini wajib diisi' });
      }
      const isCurrentValid = await bcrypt.compare(String(current_password), targetUser.password);
      if (!isCurrentValid && current_password !== targetUser.password) {
        return res.status(401).json({ message: 'Password saat ini salah' });
      }
    }

    const hashedPassword = await bcrypt.hash(String(new_password), 10);

    await db.execute('UPDATE Pengguna SET password = ? WHERE id_pengguna = ?', [hashedPassword, targetUser.id_pengguna]);

    res.status(200).json({ message: 'Password berhasil direset' });

  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

const logout = (req, res) => {
  res.clearCookie('token', getAuthCookieOptions(process.env, { includeMaxAge: false }));
  res.status(200).json({ message: 'Berhasil keluar (logout)' });
};

module.exports = {
  login,
  register,
  resetPassword,
  logout
};
