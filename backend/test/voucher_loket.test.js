const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const voucherController = require('../src/controllers/voucher.controller');
const transaksiController = require('../src/controllers/transaksi.controller');
const voucherRoutes = require('../src/routes/voucher.routes');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

function withStubbedDb({ executeImpl, getConnectionImpl }, fn) {
  const origExec = db.execute;
  const origGetConn = db.getConnection;
  if (executeImpl) db.execute = executeImpl;
  if (getConnectionImpl) db.getConnection = getConnectionImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      db.execute = origExec;
      db.getConnection = origGetConn;
    });
}

test('US-18 getAllLoketAnggota [Positif & Negatif]: daftar loket mengembalikan akumulasi tersimpan & tolak tahun ilegal (400)', async () => {
  const mockConn = {
    release() {},
    async query(sql) {
      if (sql.includes('SELECT nominal_voucher FROM pengaturan_voucher')) {
        return [[{ nominal_voucher: 100000 }]];
      }
      if (sql.includes('FROM anggota a') && sql.includes('LEFT JOIN klaim_voucher_bulanan')) {
        return [[
          {
            nrp: '3112001',
            nama: 'Serda Budi',
            pangkat: 'Serda',
            jenis_anggota: 'Militer',
            saldo_voucher: '200000.00',
            jumlah_bulan_diambil: 3,
            total_nominal_diambil: '300000.00',
            terakhir_klaim: '2026-03-05 10:00:00'
          }
        ]];
      }
      return [[{ total: 1 }]];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const resOk = createMockRes();
    await voucherController.getAllLoketAnggota({ query: { tahun: '2026', search: '3112' } }, resOk);
    assert.equal(resOk.statusCode, 200);
    assert.equal(resOk.body.tahun, 2026);
    assert.equal(resOk.body.maksimal_tahunan, 1200000);
    assert.equal(resOk.body.data.length, 1);
    assert.equal(resOk.body.data[0].jumlah_bulan_diambil, 3);
    assert.equal(resOk.body.data[0].jumlah_bulan_tersimpan, 9);
    assert.equal(resOk.body.data[0].total_akumulasi_tersimpan, 900000);

    const resBadYear = createMockRes();
    await voucherController.getAllLoketAnggota({ query: { tahun: '1999' } }, resBadYear);
    assert.equal(resBadYear.statusCode, 400);
  });
});

test('US-18 getLoketVoucherAnggota [Positif & Negatif]: merangkum 12 bulan Januari-Desember & 404 anggota tidak ditemukan', async () => {
  let missingMode = false;
  const mockConn = {
    release() {},
    async query(sql) {
      if (sql.includes('SELECT nominal_voucher FROM pengaturan_voucher')) {
        return [[{ nominal_voucher: 100000 }]];
      }
      if (sql.includes('FROM anggota WHERE nrp = ?')) {
        return missingMode
          ? [[]]
          : [[{
              nrp: '3112001',
              nama: 'Serda Budi',
              pangkat: 'Serda',
              jenis_anggota: 'Militer',
              saldo_voucher: '300000.00',
              is_active: 1
            }]];
      }
      if (sql.includes('FROM klaim_voucher_bulanan k')) {
        return [[
          {
            id_klaim: 10,
            bulan: 1,
            tahun: 2026,
            nominal: '100000.00',
            kode_klaim: 'KLM-1',
            id_petugas: 1,
            keterangan: 'Loket',
            waktu_klaim: '2026-01-05 09:00:00',
            nama_petugas: 'Admin Sistem'
          },
          {
            id_klaim: 11,
            bulan: 4,
            tahun: 2026,
            nominal: '100000.00',
            kode_klaim: 'KLM-2',
            id_petugas: 1,
            keterangan: null,
            waktu_klaim: '2026-04-02 10:00:00',
            nama_petugas: 'Admin Sistem'
          }
        ]];
      }
      return [[]];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const resOk = createMockRes();
    await voucherController.getLoketVoucherAnggota({ params: { nrp: '3112001' }, query: { tahun: '2026' } }, resOk);
    assert.equal(resOk.statusCode, 200);
    assert.equal(resOk.body.daftar_bulan.length, 12);
    assert.equal(resOk.body.daftar_bulan[0].nama_bulan, 'Januari');
    assert.equal(resOk.body.daftar_bulan[0].status, 'Sudah Diambil');
    assert.equal(resOk.body.daftar_bulan[1].status, 'Tersimpan');
    assert.equal(resOk.body.daftar_bulan[3].nama_bulan, 'April');
    assert.equal(resOk.body.daftar_bulan[3].status, 'Sudah Diambil');
    assert.equal(resOk.body.daftar_bulan[11].nama_bulan, 'Desember');
    assert.equal(resOk.body.ringkasan.jumlah_bulan_diambil, 2);
    assert.equal(resOk.body.ringkasan.jumlah_bulan_tersimpan, 10);
    assert.equal(resOk.body.ringkasan.total_akumulasi_tersimpan, 1000000);

    missingMode = true;
    const resNotFound = createMockRes();
    await voucherController.getLoketVoucherAnggota({ params: { nrp: '9999999' }, query: { tahun: '2026' } }, resNotFound);
    assert.equal(resNotFound.statusCode, 404);
  });
});

test('US-18 klaimVoucherBulanan [Positif & Negatif]: klaim multi-bulan atomik, tolak bulan ilegal, dan tolak double-claim (400)', async () => {
  const resEmpty = createMockRes();
  await voucherController.klaimVoucherBulanan({ body: { nrp: '3112001', tahun: 2026, bulan_list: [] } }, resEmpty);
  assert.equal(resEmpty.statusCode, 400);

  const resInvalidMonth = createMockRes();
  await voucherController.klaimVoucherBulanan({ body: { nrp: '3112001', tahun: 2026, bulan_list: [13] } }, resInvalidMonth);
  assert.equal(resInvalidMonth.statusCode, 400);

  const insertedParams = [];
  let committed = false;
  let rolledBack = false;
  let existingRows = [];

  const mockConn = {
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() { rolledBack = true; },
    release() {},
    async query(sql, params) {
      if (sql.includes('SELECT nrp, nama, pangkat FROM anggota')) {
        return [[{ nrp: '3112001', nama: 'Serda Budi', pangkat: 'Serda' }]];
      }
      if (sql.includes('SELECT nominal_voucher FROM pengaturan_voucher')) {
        return [[{ nominal_voucher: 100000 }]];
      }
      if (sql.includes('SELECT bulan FROM klaim_voucher_bulanan')) {
        return [existingRows];
      }
      if (sql.includes('INSERT INTO klaim_voucher_bulanan')) {
        insertedParams.push(params);
        return [{ insertId: insertedParams.length }];
      }
      return [[]];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const resSuccess = createMockRes();
    await voucherController.klaimVoucherBulanan(
      {
        body: { nrp: '3112001', tahun: 2026, bulan_list: [3, 1, 3], keterangan: 'Ambil Jan & Mar' },
        user: { id_pengguna: 1 }
      },
      resSuccess
    );
    assert.equal(resSuccess.statusCode, 201);
    assert.equal(committed, true);
    assert.equal(insertedParams.length, 2); // Duplikat bulan [3] terdeduplikasi
    assert.deepEqual(resSuccess.body.data.bulan_list, [1, 3]);
    assert.equal(resSuccess.body.data.total_nominal, 200000);

    // Negatif: bulan yang sudah pernah diambil harus rollback + 400
    existingRows = [{ bulan: 1 }];
    committed = false;
    rolledBack = false;
    const resDup = createMockRes();
    await voucherController.klaimVoucherBulanan(
      { body: { nrp: '3112001', tahun: 2026, bulan_list: [1, 2] }, user: { id_pengguna: 1 } },
      resDup
    );
    assert.equal(resDup.statusCode, 400);
    assert.equal(rolledBack, true);
    assert.equal(committed, false);
  });
});

test('US-18 createTransaksi [Negatif Kasir Grosir]: menolak pembayaran voucher (> 0) di Kasir Grosir (400)', async () => {
  let rolledBack = false;
  const mockConn = {
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() { throw new Error('Should not commit Grosir voucher transaction'); },
    release() {},
    async execute(sql) {
      if (sql.includes('INSERT INTO transaksi')) {
        return [{ insertId: 501 }];
      }
      if (sql.includes('SELECT * FROM barang WHERE id_barang = ? FOR UPDATE')) {
        return [[{
          id_barang: 10,
          nama_barang: 'Beras 5Kg',
          harga_beli: 55000,
          harga_swalayan: 68000,
          harga_grosir: 64000,
          stok_swalayan: 10,
          stok_grosir: 10
        }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const res = createMockRes();
    await transaksiController.createTransaksi(
      {
        body: {
          jenis_transaksi: 'Grosir',
          nrp: '3112001',
          nominal_voucher: 50000,
          metode_pembayaran: 'Tunai',
          items: [{ id_barang: 10, quantity: 1 }]
        },
        user: { id_pengguna: 3 }
      },
      res
    );
    assert.equal(res.statusCode, 400);
    assert.equal(rolledBack, true);
    assert.match(res.body.message, /hanya berlaku di unit Kasir Swalayan/i);
  });
});

test('US-18 voucher.routes /loket RBAC: izinkan Admin Sistem & Kasir Swalayan, tolak Kasir Grosir & Admin Gudang (403)', async () => {
  const getLoketLayer = voucherRoutes.stack.find((l) => l.route && l.route.path === '/loket' && l.route.methods.get);
  const postKlaimLayer = voucherRoutes.stack.find((l) => l.route && l.route.path === '/loket/klaim' && l.route.methods.post);
  assert.ok(getLoketLayer);
  assert.ok(postKlaimLayer);

  const rbacGet = getLoketLayer.route.stack[1].handle;
  const rbacPost = postKlaimLayer.route.stack[1].handle;
  const authMw = getLoketLayer.route.stack[0].handle;

  // Pastikan verifyToken menolak request tanpa token (401)
  let unauthNext = false;
  const resUnauth = createMockRes();
  authMw({ headers: {} }, resUnauth, () => { unauthNext = true; });
  assert.equal(unauthNext, false);
  assert.equal(resUnauth.statusCode, 401);

  for (const role of ['Admin Sistem', 'Kasir Swalayan']) {
    await withStubbedDb({ executeImpl: async () => [[{ nama_role: role }]] }, async () => {
      let nextCalled = false;
      await rbacGet({ user: { id_role: 1 } }, createMockRes(), () => { nextCalled = true; });
      assert.equal(nextCalled, true, `${role} harus diizinkan GET /loket`);
    });
  }

  for (const role of ['Kasir Grosir', 'Admin Gudang']) {
    await withStubbedDb({ executeImpl: async () => [[{ nama_role: role }]] }, async () => {
      let nextCalled = false;
      const resBlocked = createMockRes();
      await rbacPost({ user: { id_role: 5 } }, resBlocked, () => { nextCalled = true; });
      assert.equal(nextCalled, false, `${role} harus ditolak POST /loket/klaim`);
      assert.equal(resBlocked.statusCode, 403);
    });
  }
});
