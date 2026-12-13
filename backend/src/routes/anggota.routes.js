const express = require('express');
const router = express.Router();
const anggotaController = require('../controllers/anggota.controller');
const { verifyToken, verifyAdmin, authorizeRole } = require('../middleware/auth.middleware');

const ALLOWED_REKAP_ANGGOTA_ROLES = ['Admin Sistem', 'Supervisor', 'Pimpinan'];

// GET rekap voucher seluruh anggota (khusus Admin Sistem / Supervisor / Pimpinan)
router.get('/rekap-voucher', verifyToken, authorizeRole(ALLOWED_REKAP_ANGGOTA_ROLES), anggotaController.getRekapVoucherAll);

// GET detail cetak laporan resmi anggota individu
router.get('/:nrp/detail-cetak', verifyToken, authorizeRole(ALLOWED_REKAP_ANGGOTA_ROLES), anggotaController.getDetailCetakAnggota);

// GET all anggota
router.get('/', verifyToken, anggotaController.getAllAnggota);

// GET anggota by NRP
router.get('/:nrp', verifyToken, anggotaController.getAnggotaByNrp);

// POST anggota baru
router.post('/', verifyToken, verifyAdmin, anggotaController.createAnggota);

// PUT update anggota
router.put('/:nrp', verifyToken, verifyAdmin, anggotaController.updateAnggota);

// POST impor batch excel anggota
router.post('/impor-excel', verifyToken, verifyAdmin, anggotaController.importAnggotaBatch);

// DELETE anggota (soft delete)
router.delete('/:nrp', verifyToken, verifyAdmin, anggotaController.deleteAnggota);

// GET riwayat transaksi (SHU) anggota
router.get('/:nrp/transaksi', verifyToken, anggotaController.getRiwayatTransaksiAnggota);

module.exports = router;
