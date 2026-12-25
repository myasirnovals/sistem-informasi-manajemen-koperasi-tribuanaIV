const express = require('express');
const router = express.Router();
const barangController = require('../controllers/barang.controller');
const { verifyToken, verifyAdmin, authorizeRole } = require('../middleware/auth.middleware');

const ALLOWED_MUTASI_ROLES = ['Admin Sistem', 'Admin Penjualan', 'Admin Gudang'];

// Protect routes with token
router.use(verifyToken);

router.get('/alert-belum-diset', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.getBarangBelumDiset);
router.get('/peringatan-stok', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.getPeringatanStok);
router.get('/opname', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.getRiwayatPenyesuaianStok);
router.post('/opname', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.createStockOpname);
router.post('/rusak', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.catatBarangRusak);
router.get('/mutasi', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.getRiwayatMutasi);
router.get('/mutasi/:id', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.getMutasiById);
router.post('/mutasi', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.mutasiBarang);

router.get('/', barangController.getAllBarang); // Semua role yang login (termasuk kasir) bisa melihat daftar barang
router.get('/:id', barangController.getBarangById);
router.get('/:id/riwayat', barangController.getRiwayatPembelianBarang);

router.post('/', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.createBarang);
router.put('/:id', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.updateBarang);
router.delete('/:id', authorizeRole(ALLOWED_MUTASI_ROLES), barangController.deleteBarang);

module.exports = router;
