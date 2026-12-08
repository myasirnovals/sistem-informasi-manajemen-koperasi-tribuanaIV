const express = require('express');
const router = express.Router();
const barangController = require('../controllers/barang.controller');
const { verifyToken, verifyAdmin, authorizeRole } = require('../middleware/auth.middleware');

const ALLOWED_MUTASI_ROLES = ['Admin Sistem', 'Admin Penjualan', 'Admin Gudang'];

// Protect routes with token
router.use(verifyToken);

router.get('/alert-belum-diset', verifyAdmin, barangController.getBarangBelumDiset);
router.get('/mutasi', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.getRiwayatMutasi);
router.get('/mutasi/:id', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.getMutasiById);
router.post('/mutasi', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.mutasiBarang);

router.get('/', barangController.getAllBarang); // Semua role yang login (termasuk kasir) bisa melihat daftar barang
router.get('/:id', barangController.getBarangById);
router.get('/:id/riwayat', barangController.getRiwayatPembelianBarang);

router.post('/', verifyAdmin, barangController.createBarang);
router.put('/:id', verifyAdmin, barangController.updateBarang);
router.delete('/:id', verifyAdmin, barangController.deleteBarang);

module.exports = router;
