const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
require('dotenv').config();

const db = require('./config/db');
const { createCorsOptions, securityHeaders } = require('./middleware/security.middleware');

const authRoutes = require('./routes/auth.routes');
const roleRoutes = require('./routes/role.routes');
const userRoutes = require('./routes/user.routes');
const barangRoutes = require('./routes/barang.routes');
const transaksiRoutes = require('./routes/transaksi.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const voucherRoutes = require('./routes/voucher.routes');
const pembelianRoutes = require('./routes/pembelian.routes');
const anggotaRoutes = require('./routes/anggota.routes');
const supplierRoutes = require('./routes/supplier.routes');
const hutangRoutes = require('./routes/hutang.routes');
const laporanRoutes = require('./routes/laporan.routes');

const app = express();

// Di belakang reverse proxy (Vercel / Nginx) agar X-Forwarded-Proto HTTPS terdeteksi
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(securityHeaders);
app.use(cors(createCorsOptions()));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Basic & healthcheck routes
app.get(['/', '/api'], (req, res) => {
  res.json({
    message: 'Welcome to POS Koperasi Tribuana IV API',
    environment: process.env.NODE_ENV || 'development',
  });
});

app.get('/api/health', async (req, res) => {
  try {
    await db.query('SELECT 1 AS ok');
    return res.status(200).json({
      status: 'ok',
      database: 'connected',
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('[HEALTHCHECK] Database check failed:', error.message);
    return res.status(503).json({
      status: 'degraded',
      database: 'disconnected',
      environment: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
    });
  }
});

// Register API routes
app.use('/api/auth', authRoutes);
app.use('/api/roles', roleRoutes);
app.use('/api/users', userRoutes);
app.use('/api/barang', barangRoutes);
app.use('/api/transaksi', transaksiRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/voucher', voucherRoutes);
app.use('/api/pembelian', pembelianRoutes);
app.use('/api/anggota', anggotaRoutes);
app.use('/api/supplier', supplierRoutes);
app.use('/api/hutang', hutangRoutes);
app.use('/api/laporan', laporanRoutes);

module.exports = app;
