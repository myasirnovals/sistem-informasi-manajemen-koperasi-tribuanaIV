const express = require('express');
const router = express.Router();
const voucherController = require('../controllers/voucher.controller');
const { verifyToken, verifyAdmin, authorizeRole } = require('../middleware/auth.middleware');

const ALLOWED_LOKET_ROLES = ['Admin Sistem', 'Admin Penjualan', 'Supervisor', 'Kasir Swalayan'];

// GET pengaturan & statistik voucher
router.get('/pengaturan', verifyToken, verifyAdmin, voucherController.getPengaturanVoucher);

// PUT update pengaturan voucher
router.put('/pengaturan', verifyToken, verifyAdmin, voucherController.updatePengaturanVoucher);

// GET riwayat/log distribusi voucher
router.get('/riwayat', verifyToken, verifyAdmin, voucherController.getRiwayatDistribusi);

// POST eksekusi distribusi voucher
router.post('/distribusi', verifyToken, verifyAdmin, voucherController.distribusiVoucher);

// Loket Pengambilan & Akumulasi Voucher Bulanan Anggota (US-18 / #24)
router.get('/loket', verifyToken, authorizeRole(ALLOWED_LOKET_ROLES), voucherController.getAllLoketAnggota);
router.get('/loket/:nrp', verifyToken, authorizeRole(ALLOWED_LOKET_ROLES), voucherController.getLoketVoucherAnggota);
router.post('/loket/klaim', verifyToken, authorizeRole(ALLOWED_LOKET_ROLES), voucherController.klaimVoucherBulanan);

// GET trigger cron otomatis (Vercel Cron)
router.get('/cron', voucherController.triggerAutoDistributionCron);

module.exports = router;
