const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
require('dotenv').config();
const { createCorsOptions, securityHeaders } = require('./middleware/security.middleware');

const app = express();
const port = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(securityHeaders);
app.use(cors(createCorsOptions()));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(morgan('dev'));

// Basic route
app.get('/', (req, res) => {
  res.json({ message: 'Welcome to POS Koperasi Tribuana IV API' });
});

// Import routes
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

const { cekDistribusiOtomatisHarian } = require('./controllers/voucher.controller');

app.listen(port, () => {
  console.log(`Server is running on port ${port}`);
  // Cek jadwal distribusi otomatis voucher bulanan
  cekDistribusiOtomatisHarian();
  setInterval(() => {
    cekDistribusiOtomatisHarian();
  }, 6 * 60 * 60 * 1000);
});
