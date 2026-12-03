const express = require('express');
const router = express.Router();
const {
  getLaporanHarian,
  getLaporanBulanan,
  getLaporanTahunan,
  getLaporanSHU,
  getRiwayatBelanjaAnggota,
  getRekonsiliasiKas,
  submitRekonsiliasiKas,
  verifikasiRekonsiliasiKas
} = require('../controllers/laporan.controller');
const { verifyToken, authorizeRole } = require('../middleware/auth.middleware');

const ALLOWED_REPORT_ROLES = ['Admin Sistem', 'Admin Penjualan', 'Supervisor', 'Pimpinan'];
const ALLOWED_RECON_ROLES = [...ALLOWED_REPORT_ROLES, 'Kasir Swalayan', 'Kasir Grosir'];

router.use(verifyToken);

// Rekonsiliasi Kas Harian (akses kasir untuk shift sendiri + admin/bendahara)
router.get('/rekonsiliasi-kas', authorizeRole(ALLOWED_RECON_ROLES), getRekonsiliasiKas);
router.post('/rekonsiliasi-kas', authorizeRole(ALLOWED_RECON_ROLES), submitRekonsiliasiKas);
router.put('/rekonsiliasi-kas/:id/verifikasi', authorizeRole(ALLOWED_REPORT_ROLES), verifikasiRekonsiliasiKas);

// Laporan manajemen & akuntansi (Admin Sistem, Admin Penjualan, Supervisor, Pimpinan)
router.use(authorizeRole(ALLOWED_REPORT_ROLES));

// GET /api/laporan/harian
router.get('/harian', getLaporanHarian);

// GET /api/laporan/bulanan
router.get('/bulanan', getLaporanBulanan);

// GET /api/laporan/tahunan
router.get('/tahunan', getLaporanTahunan);

// POST /api/laporan/shu
router.post('/shu', getLaporanSHU);

// GET /api/laporan/riwayat-belanja-anggota
router.get('/riwayat-belanja-anggota', getRiwayatBelanjaAnggota);

module.exports = router;
