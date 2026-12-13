const express = require('express');
const router = express.Router();
const pembelianController = require('../controllers/pembelian.controller');
const { verifyToken, verifyAdmin, authorizeRole } = require('../middleware/auth.middleware');

const ALLOWED_VIEW_PEMBELIAN_ROLES = ['Admin Sistem', 'Admin Pembelian', 'Admin Order', 'Admin Gudang', 'Admin Penjualan'];

// GET all pembelian (khusus role operasional gudang & pembelian, bukan kasir)
router.get('/', verifyToken, authorizeRole(ALLOWED_VIEW_PEMBELIAN_ROLES), pembelianController.getAllPembelian);

// GET pembelian by ID
router.get('/:id', verifyToken, authorizeRole(ALLOWED_VIEW_PEMBELIAN_ROLES), pembelianController.getPembelianById);

// POST pembelian baru (idealnya oleh admin pembelian)
router.post('/', verifyToken, authorizeRole(['Admin Sistem', 'Admin Pembelian']), pembelianController.createPembelian);

// PUT status pembelian (idealnya oleh admin gudang)
// Disini dikasih pengecekan role lebih spesifik
router.put('/:id/status', verifyToken, authorizeRole(['Admin Sistem', 'Admin Order', 'Admin Gudang', 'Admin Penjualan']), pembelianController.updateStatus);

// PUT edit PO (hanya Admin Pembelian)
router.put('/:id/edit', verifyToken, authorizeRole(['Admin Sistem', 'Admin Pembelian']), pembelianController.editPO);

// POST mutasi PO parsial (hanya Admin Penjualan)
router.post('/:id/mutasi', verifyToken, authorizeRole(['Admin Sistem', 'Admin Penjualan']), pembelianController.mutasiPO);

module.exports = router;
