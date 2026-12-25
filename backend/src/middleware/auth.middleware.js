const jwt = require('jsonwebtoken');
const db = require('../config/db');
const { getJwtSecret } = require('../config/env');

const verifyToken = (req, res, next) => {
  // Prioritize token from cookie, fallback to Authorization header for flexibility
  let token = req.cookies?.token;
  
  if (!token) {
    const authHeader = req.headers['authorization'];
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.split(' ')[1];
    }
  }

  if (!token) {
    return res.status(401).json({ message: 'Token tidak ditemukan. Silakan login kembali.' });
  }

  let jwtSecret;
  try {
    jwtSecret = getJwtSecret();
  } catch (error) {
    console.error('JWT configuration error:', error.message);
    return res.status(500).json({ message: 'Konfigurasi autentikasi server belum lengkap.' });
  }

  jwt.verify(token, jwtSecret, (err, decoded) => {
    if (err) {
      return res.status(401).json({ message: 'Akses ditolak, token tidak valid atau kadaluarsa.' });
    }
    
    req.user = decoded;
    next();
  });
};

const STRICT_ADMIN_ROLES = ['Admin Sistem'];

const verifyAdmin = async (req, res, next) => {
  try {
    const id_role = req.user.id_role;

    const [roles] = await db.execute('SELECT * FROM role WHERE id_role = ?', [id_role]);

    if (roles.length === 0) {
      return res.status(403).json({ message: 'Role (peran) tidak ditemukan' });
    }

    const roleName = String(roles[0].nama_role || '').trim();

    if (STRICT_ADMIN_ROLES.includes(roleName)) {
      next();
    } else {
      return res.status(403).json({ message: 'Akses khusus Admin Sistem. Anda tidak diizinkan.' });
    }
  } catch (error) {
    return res.status(500).json({ message: 'Terjadi kesalahan saat memeriksa hak akses' });
  }
};

const authorizeRole = (allowedRoles) => {
  return async (req, res, next) => {
    try {
      const id_role = req.user.id_role;
      const [roles] = await db.execute('SELECT * FROM role WHERE id_role = ?', [id_role]);
      
      if (roles.length === 0) {
        return res.status(403).json({ message: 'Role (peran) tidak ditemukan' });
      }

      const roleName = roles[0].nama_role;

      if (allowedRoles.includes(roleName)) {
        next();
      } else {
        return res.status(403).json({ message: 'Anda tidak memiliki akses untuk aksi ini.' });
      }
    } catch (error) {
      return res.status(500).json({ message: 'Terjadi kesalahan saat memeriksa hak akses' });
    }
  };
};

module.exports = {
  verifyToken,
  verifyAdmin,
  authorizeRole
};
