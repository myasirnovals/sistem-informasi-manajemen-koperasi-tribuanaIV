const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
require('dotenv').config();

const db = require('../../src/config/db');

const API_HOST = process.env.TEST_API_HOST || '127.0.0.1';
const API_PORT = Number(process.env.TEST_API_PORT || process.env.PORT || 3000);

function apiRequest(method, path, { body = null, cookie = null } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const headers = { 'Content-Type': 'application/json' };
    if (cookie) headers.Cookie = cookie;
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);

    const req = http.request(
      { hostname: API_HOST, port: API_PORT, path: `/api${path}`, method, headers },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          let json = raw;
          try { json = JSON.parse(raw); } catch (_) { /* keep raw */ }
          const setCookie = res.headers['set-cookie']
            ? res.headers['set-cookie'].map((c) => c.split(';')[0]).join('; ')
            : null;
          resolve({ status: res.statusCode, data: json, cookie: setCookie });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const ts = Date.now();
const ctx = {
  adminCookie: null,
  kasirCookie: null,
  supplierId: null,
  barangId1: null,
  barangId2: null,
  nrp: `QA${String(ts).slice(-8)}`,
  transaksiId: null,
  voidItemId: null,
  voidTrxId: null,
  rekonId: null
};

test.after(async () => {
  // Cleanup seluruh data uji secara aman agar database tetap bersih
  try {
    if (ctx.rekonId) {
      await db.execute('DELETE FROM rekonsiliasi_kas WHERE id_rekonsiliasi = ?', [ctx.rekonId]);
    }
    if (ctx.voidItemId) {
      await db.execute('DELETE FROM void_log WHERE id_void = ?', [ctx.voidItemId]);
    }
    if (ctx.voidTrxId) {
      await db.execute('DELETE FROM void_log WHERE id_void = ?', [ctx.voidTrxId]);
    }
    if (ctx.transaksiId) {
      await db.execute('DELETE FROM jurnal_akuntansi WHERE id_transaksi_referensi = ?', [ctx.transaksiId]);
      await db.execute('DELETE FROM detail_transaksi WHERE id_transaksi = ?', [ctx.transaksiId]);
      await db.execute('DELETE FROM transaksi WHERE id_transaksi = ?', [ctx.transaksiId]);
    }
    if (ctx.barangId1) {
      await db.execute('DELETE FROM penyesuaian_stok WHERE id_barang = ?', [ctx.barangId1]);
      await db.execute('DELETE FROM mutasi_stok WHERE id_barang = ?', [ctx.barangId1]);
      await db.execute('DELETE FROM barang WHERE id_barang = ?', [ctx.barangId1]);
    }
    if (ctx.barangId2) {
      await db.execute('DELETE FROM penyesuaian_stok WHERE id_barang = ?', [ctx.barangId2]);
      await db.execute('DELETE FROM barang WHERE id_barang = ?', [ctx.barangId2]);
    }
    if (ctx.supplierId) {
      await db.execute('DELETE FROM supplier WHERE id_supplier = ?', [ctx.supplierId]);
    }
    await db.execute('DELETE FROM klaim_voucher_bulanan WHERE nrp = ?', [ctx.nrp]);
    await db.execute('DELETE FROM anggota WHERE nrp = ?', [ctx.nrp]);
  } catch (err) {
    console.warn('Cleanup warning:', err.message);
  }
});

test('IT-01 & IT-02 [Positif & Negatif]: Login admin & kasir, tolak password salah (401) & tanpa token (401)', async () => {
  const resNoAuth = await apiRequest('GET', '/laporan/bulanan');
  assert.equal(resNoAuth.status, 401);

  const resWrongPw = await apiRequest('POST', '/auth/login', {
    body: { username: 'admin_sistem', password: 'password_salah_qa' }
  });
  assert.equal(resWrongPw.status, 401);

  const resAdmin = await apiRequest('POST', '/auth/login', {
    body: { username: 'admin_sistem', password: 'admin' }
  });
  assert.equal(resAdmin.status, 200);
  assert.ok(resAdmin.cookie);
  assert.equal(resAdmin.data.user.password, undefined);
  assert.equal(resAdmin.data.user.pin, undefined);
  ctx.adminCookie = resAdmin.cookie;

  const resKasir = await apiRequest('POST', '/auth/login', {
    body: { username: 'kasir_swalayan', password: 'admin' }
  });
  assert.equal(resKasir.status, 200);
  assert.ok(resKasir.cookie);
  ctx.kasirCookie = resKasir.cookie;
});

test('IT-03 [Negatif RBAC]: Kasir diblokir (403) pada endpoint laporan manajemen & master barang', async () => {
  const resLap = await apiRequest('GET', '/laporan/bulanan?bulan=12&tahun=2026', { cookie: ctx.kasirCookie });
  assert.equal(resLap.status, 403);

  const resBrg = await apiRequest('POST', '/barang', {
    cookie: ctx.kasirCookie,
    body: { nama_barang: 'Illegal Kasir Item' }
  });
  assert.equal(resBrg.status, 403);
});

test('IT-04 [Positif & Negatif]: CRUD Supplier & Barang + penolakan duplikat barcode', async () => {
  const resSup = await apiRequest('POST', '/supplier', {
    cookie: ctx.adminCookie,
    body: { nama_supplier: `PT QA Integration ${ts}`, kontak: '0812345678', alamat: 'Batujajar' }
  });
  assert.equal(resSup.status, 201);
  ctx.supplierId = resSup.data.id;

  const resBrg1 = await apiRequest('POST', '/barang', {
    cookie: ctx.adminCookie,
    body: {
      nama_barang: `QA Beras ${ts}`,
      golongan: 'Sembako',
      barcode: `QAB1-${ts}`,
      harga_beli: 50000,
      harga_swalayan: 65000,
      harga_grosir: 60000,
      stok_gudang: 20,
      stok_swalayan: 5,
      stok_grosir: 5,
      stok_minimal: 3,
      satuan_swalayan: 'Pcs',
      satuan_grosir: 'Dus',
      id_supplier: ctx.supplierId,
      min_beli: 1,
      isi_koli: 10
    }
  });
  assert.equal(resBrg1.status, 201);
  ctx.barangId1 = resBrg1.data.id_barang;

  // Negatif: duplikat barcode + supplier -> 400
  const resDup = await apiRequest('POST', '/barang', {
    cookie: ctx.adminCookie,
    body: {
      nama_barang: `QA Beras Dup ${ts}`,
      barcode: `QAB1-${ts}`,
      id_supplier: ctx.supplierId
    }
  });
  assert.equal(resDup.status, 400);

  const resBrg2 = await apiRequest('POST', '/barang', {
    cookie: ctx.adminCookie,
    body: {
      nama_barang: `QA Gula ${ts}`,
      golongan: 'Sembako',
      barcode: `QAB2-${ts}`,
      harga_beli: 12000,
      harga_swalayan: 15000,
      harga_grosir: 14000,
      stok_gudang: 5,
      stok_swalayan: 2,
      stok_grosir: 2,
      id_supplier: ctx.supplierId
    }
  });
  assert.equal(resBrg2.status, 201);
  ctx.barangId2 = resBrg2.data.id_barang;
});

test('IT-05 [Positif & Negatif]: Mutasi stok Gudang ke Swalayan secara atomik + tolak stok gudang kurang', async () => {
  const resOver = await apiRequest('POST', '/barang/mutasi', {
    cookie: ctx.adminCookie,
    body: { id_barang: ctx.barangId1, tujuan: 'Swalayan', jumlah: 999 }
  });
  assert.equal(resOver.status, 400);

  const resOk = await apiRequest('POST', '/barang/mutasi', {
    cookie: ctx.adminCookie,
    body: { id_barang: ctx.barangId1, tujuan: 'Swalayan', jumlah: 5, catatan: 'QA Integration Mutasi' }
  });
  assert.equal(resOk.status, 200);
  assert.ok(resOk.data.bukti_mutasi);

  const [[brg]] = await db.execute('SELECT stok_gudang, stok_swalayan FROM barang WHERE id_barang = ?', [ctx.barangId1]);
  assert.equal(brg.stok_gudang, 15);
  assert.equal(brg.stok_swalayan, 10);
});

test('IT-06 & IT-07 [Positif ACID]: Anggota + Checkout Swalayan Voucher Rp 100.000 + Jurnal & Stok', async () => {
  const resAng = await apiRequest('POST', '/anggota', {
    cookie: ctx.adminCookie,
    body: { nrp: ctx.nrp, nama: 'Prada QA Live', pangkat: 'Prada', jenis_anggota: 'Militer' }
  });
  assert.equal(resAng.status, 201);

  const resUpd = await apiRequest('PUT', `/anggota/${ctx.nrp}`, {
    cookie: ctx.adminCookie,
    body: { saldo_voucher: 200000, simpanan: 1000000 }
  });
  assert.equal(resUpd.status, 200);

  const resTrx = await apiRequest('POST', '/transaksi', {
    cookie: ctx.kasirCookie,
    body: {
      jenis_transaksi: 'Swalayan',
      nrp: ctx.nrp,
      metode_pembayaran: 'Cash',
      nominal_voucher: 100000,
      items: [{ id_barang: ctx.barangId1, quantity: 2, diskon: 0 }] // 2 * 65.000 = 130.000
    }
  });
  assert.equal(resTrx.status, 201);
  assert.equal(resTrx.data.total_bayar, 130000);
  ctx.transaksiId = resTrx.data.id_transaksi;

  const [[brg]] = await db.execute('SELECT stok_swalayan FROM barang WHERE id_barang = ?', [ctx.barangId1]);
  assert.equal(brg.stok_swalayan, 8); // 10 - 2

  const [[ang]] = await db.execute('SELECT saldo_voucher FROM anggota WHERE nrp = ?', [ctx.nrp]);
  assert.equal(parseFloat(ang.saldo_voucher), 100000); // 200.000 - 100.000
});

test('IT-08 [Negatif ACID Rollback]: Transaksi 2 item gagal di item ke-2 -> stok item ke-1 TIDAK berkurang', async () => {
  const resFail = await apiRequest('POST', '/transaksi', {
    cookie: ctx.kasirCookie,
    body: {
      jenis_transaksi: 'Swalayan',
      metode_pembayaran: 'Cash',
      items: [
        { id_barang: ctx.barangId1, quantity: 1, diskon: 0 },
        { id_barang: ctx.barangId2, quantity: 999, diskon: 0 }
      ]
    }
  });
  assert.equal(resFail.status, 400);

  const [[brg1]] = await db.execute('SELECT stok_swalayan FROM barang WHERE id_barang = ?', [ctx.barangId1]);
  assert.equal(brg1.stok_swalayan, 8); // Tetap 8 karena ROLLBACK!
});

test('IT-09 [Positif & Negatif Void PIN]: Void item & void transaksi mengembalikan stok + voucher & hash PIN di DB', async () => {
  // Pastikan PIN supervisor admin_sistem diset ke 123456
  const resPin = await apiRequest('PUT', '/users/1/pin', {
    cookie: ctx.adminCookie,
    body: { pin: '123456' }
  });
  assert.equal(resPin.status, 200);

  // Negatif: PIN salah -> 403
  const resBadPin = await apiRequest('POST', '/transaksi/void-item', {
    cookie: ctx.kasirCookie,
    body: { id_barang: ctx.barangId1, alasan: 'Salah scan', supervisor_pin: '000000', nominal_batal: 65000 }
  });
  assert.equal(resBadPin.status, 403);

  // Positif: Void item keranjang -> 201 & hash tersimpan (bukan plaintext)
  const resVoidItem = await apiRequest('POST', '/transaksi/void-item', {
    cookie: ctx.kasirCookie,
    body: { id_barang: ctx.barangId1, alasan: 'QA Salah scan', supervisor_pin: '123456', nominal_batal: 65000 }
  });
  assert.equal(resVoidItem.status, 201);
  ctx.voidItemId = resVoidItem.data.data.id_void;

  const [[logRow]] = await db.execute('SELECT supervisor_pin FROM void_log WHERE id_void = ?', [ctx.voidItemId]);
  assert.notEqual(logRow.supervisor_pin, '123456');
  assert.ok(logRow.supervisor_pin.startsWith('$2'));

  // Positif: Void transaksi penuh -> stok & voucher kembali utuh
  const resVoidTrx = await apiRequest('POST', `/transaksi/${ctx.transaksiId}/void`, {
    cookie: ctx.adminCookie,
    body: { supervisor_pin: '123456', alasan: 'QA Void Transaksi' }
  });
  assert.equal(resVoidTrx.status, 200);
  ctx.voidTrxId = resVoidTrx.data.id_void;

  const [[brg]] = await db.execute('SELECT stok_swalayan FROM barang WHERE id_barang = ?', [ctx.barangId1]);
  assert.equal(brg.stok_swalayan, 10); // Kembali 10

  const [[ang]] = await db.execute('SELECT saldo_voucher FROM anggota WHERE nrp = ?', [ctx.nrp]);
  assert.equal(parseFloat(ang.saldo_voucher), 200000); // Kembali 200.000
});

test('IT-10 [Positif & Negatif Rekonsiliasi Kas]: Kasir submit setoran, Admin verifikasi, tolak uang negatif', async () => {
  const today = new Date();
  const tanggal = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const resGet = await apiRequest('GET', `/laporan/rekonsiliasi-kas?tanggal=${tanggal}`, { cookie: ctx.kasirCookie });
  assert.equal(resGet.status, 200);
  assert.ok(resGet.data.ringkasan_kas);

  const resNeg = await apiRequest('POST', '/laporan/rekonsiliasi-kas', {
    cookie: ctx.kasirCookie,
    body: { tanggal, uang_fisik: -5000 }
  });
  assert.equal(resNeg.status, 400);

  const resPost = await apiRequest('POST', '/laporan/rekonsiliasi-kas', {
    cookie: ctx.kasirCookie,
    body: { tanggal, shift: 'Pagi', uang_fisik: resGet.data.ringkasan_kas.uang_seharusnya_di_laci, catatan: 'QA Shift' }
  });
  assert.equal(resPost.status, 201);
  assert.equal(resPost.data.data.status, 'Sesuai');
  ctx.rekonId = resPost.data.data.id_rekonsiliasi;

  // Negatif: kasir tidak boleh verifikasi sendiri -> 403
  const resKasirVerif = await apiRequest('PUT', `/laporan/rekonsiliasi-kas/${ctx.rekonId}/verifikasi`, {
    cookie: ctx.kasirCookie,
    body: { catatan: 'Self verify' }
  });
  assert.equal(resKasirVerif.status, 403);

  // Positif: Admin Sistem verifikasi -> 200
  const resAdminVerif = await apiRequest('PUT', `/laporan/rekonsiliasi-kas/${ctx.rekonId}/verifikasi`, {
    cookie: ctx.adminCookie,
    body: { catatan: 'Cocok oleh Bendahara QA' }
  });
  assert.equal(resAdminVerif.status, 200);
});

test('IT-11 [Positif & Negatif Laporan & SHU]: Bulanan 1-31, Tahunan 12 bulan, SHU proporsional & riwayat NRP', async () => {
  const resBln = await apiRequest('GET', '/laporan/bulanan?bulan=12&tahun=2026', { cookie: ctx.adminCookie });
  assert.equal(resBln.status, 200);
  assert.equal(resBln.data.tren_harian.length, 31);
  assert.ok('total_margin_laba' in resBln.data.ringkasan);

  const resBadBln = await apiRequest('GET', '/laporan/bulanan?bulan=99&tahun=2026', { cookie: ctx.adminCookie });
  assert.equal(resBadBln.status, 400);

  const resThn = await apiRequest('GET', '/laporan/tahunan?tahun=2026', { cookie: ctx.adminCookie });
  assert.equal(resThn.status, 200);
  assert.equal(resThn.data.tren_bulanan.length, 12);

  const resShuBad = await apiRequest('POST', '/laporan/shu', {
    cookie: ctx.adminCookie,
    body: { total_shu: 1000000, porsi_simpanan: 50, porsi_belanja: 50, porsi_bagi_rata: 10 }
  });
  assert.equal(resShuBad.status, 400);

  const resShuOk = await apiRequest('POST', '/laporan/shu', {
    cookie: ctx.adminCookie,
    body: { total_shu: 1000000, porsi_simpanan: 50, porsi_belanja: 25, porsi_bagi_rata: 25, tahun: 2026 }
  });
  assert.equal(resShuOk.status, 200);
  assert.equal(Array.isArray(resShuOk.data), true);

  const resNrp = await apiRequest('GET', `/laporan/riwayat-belanja-anggota?nrp=${ctx.nrp}&tahun=2026`, { cookie: ctx.adminCookie });
  assert.equal(resNrp.status, 200);
  assert.equal(resNrp.data.data[0].nrp, ctx.nrp);
});

test('IT-12 [Positif & Negatif US-18 Loket Voucher & Aturan Kasir]: klaim multi-bulan, tolak double-claim, & tolak voucher di Grosir', async () => {
  const tahun = 2026;
  const resLoketAwal = await apiRequest('GET', `/voucher/loket/${ctx.nrp}?tahun=${tahun}`, { cookie: ctx.kasirCookie });
  assert.equal(resLoketAwal.status, 200);
  assert.equal(resLoketAwal.data.daftar_bulan.length, 12);
  assert.equal(resLoketAwal.data.ringkasan.jumlah_bulan_tersimpan, 12);

  const resKlaim = await apiRequest('POST', '/voucher/loket/klaim', {
    cookie: ctx.kasirCookie,
    body: { nrp: ctx.nrp, tahun, bulan_list: [1, 2], keterangan: 'QA Loket Klaim' }
  });
  assert.equal(resKlaim.status, 201);
  assert.ok(String(resKlaim.data.data.kode_klaim).startsWith('KLM-'));
  assert.deepEqual(resKlaim.data.data.bulan_list, [1, 2]);

  const resLoketSetelah = await apiRequest('GET', `/voucher/loket/${ctx.nrp}?tahun=${tahun}`, { cookie: ctx.kasirCookie });
  assert.equal(resLoketSetelah.status, 200);
  assert.equal(resLoketSetelah.data.daftar_bulan[0].status, 'Sudah Diambil');
  assert.equal(resLoketSetelah.data.daftar_bulan[1].status, 'Sudah Diambil');
  assert.equal(resLoketSetelah.data.daftar_bulan[2].status, 'Tersimpan');
  assert.equal(resLoketSetelah.data.ringkasan.jumlah_bulan_diambil, 2);
  assert.equal(resLoketSetelah.data.ringkasan.jumlah_bulan_tersimpan, 10);

  // Negatif: klaim ganda untuk bulan yang sama -> 400
  const resDupKlaim = await apiRequest('POST', '/voucher/loket/klaim', {
    cookie: ctx.kasirCookie,
    body: { nrp: ctx.nrp, tahun, bulan_list: [2] }
  });
  assert.equal(resDupKlaim.status, 400);

  // Positif: endpoint rekap daftar anggota loket
  const resList = await apiRequest('GET', `/voucher/loket?tahun=${tahun}&search=${ctx.nrp}`, { cookie: ctx.adminCookie });
  assert.equal(resList.status, 200);
  assert.ok(resList.data.data.some((row) => row.nrp === ctx.nrp && row.jumlah_bulan_diambil === 2));

  // Negatif: penggunaan voucher (> 0) di Kasir Grosir ditolak 400
  const resGrosirVoucher = await apiRequest('POST', '/transaksi', {
    cookie: ctx.kasirCookie,
    body: {
      jenis_transaksi: 'Grosir',
      nrp: ctx.nrp,
      nominal_voucher: 50000,
      metode_pembayaran: 'Tunai',
      items: [{ id_barang: ctx.barangId1, quantity: 1 }]
    }
  });
  assert.equal(resGrosirVoucher.status, 400);
  assert.match(resGrosirVoucher.data.message, /hanya berlaku di unit Kasir Swalayan/i);
});

test('IT-13 [Positif & Negatif US-21 Stock Opname, Barang Rusak, & Peringatan Dini]: opname, rusak/expired, riwayat, & alert stok minimum', async () => {
  // Barang1 saat ini punya stok_gudang = 15 (20 awal - 5 mutasi di IT-05) & stok_minimal = 3
  const resOpname = await apiRequest('POST', '/barang/opname', {
    cookie: ctx.adminCookie,
    body: {
      id_barang: ctx.barangId1,
      lokasi: 'Gudang',
      stok_fisik: 18,
      alasan: 'QA Stock Opname fisik lebih 3 pcs'
    }
  });
  assert.equal(resOpname.status, 201);
  assert.equal(resOpname.data.data.stok_sistem, 15);
  assert.equal(resOpname.data.data.stok_fisik, 18);
  assert.equal(resOpname.data.data.selisih, 3);
  assert.ok(String(resOpname.data.data.kode_penyesuaian).startsWith('OPN-'));

  // Negatif: stok fisik negatif ditolak 400 & role Kasir ditolak 403
  const resNegOpname = await apiRequest('POST', '/barang/opname', {
    cookie: ctx.adminCookie,
    body: { id_barang: ctx.barangId1, lokasi: 'Gudang', stok_fisik: -2, alasan: 'Invalid' }
  });
  assert.equal(resNegOpname.status, 400);

  const resKasirOpname = await apiRequest('POST', '/barang/opname', {
    cookie: ctx.kasirCookie,
    body: { id_barang: ctx.barangId1, lokasi: 'Gudang', stok_fisik: 18, alasan: 'Kasir coba opname' }
  });
  assert.equal(resKasirOpname.status, 403);

  // Positif: catat barang kedaluwarsa 16 unit -> stok Gudang menjadi 2 (<= stok_minimal 3 -> masuk peringatan dini)
  const resRusak = await apiRequest('POST', '/barang/rusak', {
    cookie: ctx.adminCookie,
    body: {
      id_barang: ctx.barangId1,
      lokasi: 'Gudang',
      jumlah: 16,
      jenis: 'Kedaluwarsa',
      tanggal_kedaluwarsa: '2026-12-31',
      alasan: 'QA Kemasan kedaluwarsa'
    }
  });
  assert.equal(resRusak.status, 201);
  assert.equal(resRusak.data.data.stok_fisik, 2);
  assert.equal(resRusak.data.data.selisih, -16);
  assert.ok(String(resRusak.data.data.kode_penyesuaian).startsWith('KDL-'));

  // Negatif: pengurangan melebihi stok tersisa ditolak 400
  const resOverRusak = await apiRequest('POST', '/barang/rusak', {
    cookie: ctx.adminCookie,
    body: { id_barang: ctx.barangId1, lokasi: 'Gudang', jumlah: 50, alasan: 'Melebihi stok' }
  });
  assert.equal(resOverRusak.status, 400);

  // Verifikasi riwayat penyesuaian stok & peringatan dini stok minimum
  const resHistory = await apiRequest('GET', '/barang/opname?limit=20', { cookie: ctx.adminCookie });
  assert.equal(resHistory.status, 200);
  const itemLogs = resHistory.data.data.filter((row) => row.id_barang === ctx.barangId1);
  assert.ok(itemLogs.length >= 2);

  const resAlert = await apiRequest('GET', '/barang/peringatan-stok?lokasi=Gudang', { cookie: ctx.adminCookie });
  assert.equal(resAlert.status, 200);
  const flagged = resAlert.data.data.find((b) => b.id_barang === ctx.barangId1);
  assert.ok(flagged);
  assert.ok(flagged.lokasi_menipis.includes('Gudang'));
});
