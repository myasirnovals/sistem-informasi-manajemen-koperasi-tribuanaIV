const express = require('express');
const router = express.Router();
const supplierController = require('../controllers/supplier.controller');
const { verifyToken, authorizeRole } = require('../middleware/auth.middleware');

const ALLOWED_SUPPLIER_WRITE_ROLES = ['Admin Sistem', 'Admin Pembelian'];

router.use(verifyToken);
// Anggap saja semua admin bisa melihat supplier, tapi idealnya dibatasi
router.get('/', supplierController.getAllSuppliers);
router.get('/:id', supplierController.getSupplierById);
router.get('/:id/barang-riwayat', supplierController.getRiwayatBarangSupplier);
router.post('/', authorizeRole(ALLOWED_SUPPLIER_WRITE_ROLES), supplierController.createSupplier);
router.put('/:id', authorizeRole(ALLOWED_SUPPLIER_WRITE_ROLES), supplierController.updateSupplier);
router.delete('/:id', authorizeRole(ALLOWED_SUPPLIER_WRITE_ROLES), supplierController.deleteSupplier);

module.exports = router;
