const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const barangController = require('../src/controllers/barang.controller');
const barangRoutes = require('../src/routes/barang.routes');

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

test('US-21 createStockOpname [Positif & BVA]: hitung selisih atomik, izinkan stok_fisik = 0, & catat OPN-*', async () => {
  const updates = [];
  const inserts = [];
  let currentStock = { id_barang: 12, nama_barang: 'Minyak 2L', barcode: 'BRG12', stok_gudang: 20, stok_swalayan: 8, stok_grosir: 5 };
  let committed = 0;

  const mockConn = {
    async beginTransaction() {},
    async commit() { committed += 1; },
    async rollback() {},
    release() {},
    async query(sql, params) {
      if (sql.includes('FROM barang WHERE id_barang = ? AND is_active = 1 FOR UPDATE')) {
        return [[{ ...currentStock }]];
      }
      if (sql.includes('UPDATE barang SET')) {
        updates.push({ sql, params });
        if (sql.includes('stok_swalayan')) currentStock.stok_swalayan = params[0];
        if (sql.includes('stok_gudang')) currentStock.stok_gudang = params[0];
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO penyesuaian_stok')) {
        inserts.push(params);
        return [{ insertId: inserts.length }];
      }
      return [[]];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    // Selisih negatif (8 -> 5 => -3)
    const resMinus = createMockRes();
    await barangController.createStockOpname(
      { body: { id_barang: 12, lokasi: 'Swalayan', stok_fisik: 5, alasan: 'Selisih rak' }, user: { id_pengguna: 7 } },
      resMinus
    );
    assert.equal(resMinus.statusCode, 201);
    assert.equal(resMinus.body.data.selisih, -3);
    assert.ok(resMinus.body.data.kode_penyesuaian.startsWith('OPN-'));

    // BVA stok_fisik = 0 di Gudang (20 -> 0 => -20)
    const resZero = createMockRes();
    await barangController.createStockOpname(
      { body: { id_barang: 12, lokasi: 'Gudang', stok_fisik: 0, alasan: 'Stok gudang kosong fisik' }, user: { id_pengguna: 7 } },
      resZero
    );
    assert.equal(resZero.statusCode, 201);
    assert.equal(resZero.body.data.stok_fisik, 0);
    assert.equal(resZero.body.data.selisih, -20);
    assert.equal(committed, 2);
    assert.equal(updates.length, 2);
    assert.equal(inserts.length, 2);
  });
});

test('US-21 createStockOpname [Negatif]: tolak stok_fisik < 0, lokasi invalid, alasan kosong, & barang 404', async () => {
  const resNeg = createMockRes();
  await barangController.createStockOpname({ body: { id_barang: 12, lokasi: 'Gudang', stok_fisik: -1, alasan: 'x' } }, resNeg);
  assert.equal(resNeg.statusCode, 400);

  const resBadLoc = createMockRes();
  await barangController.createStockOpname({ body: { id_barang: 12, lokasi: 'Kantin', stok_fisik: 5, alasan: 'x' } }, resBadLoc);
  assert.equal(resBadLoc.statusCode, 400);

  const resNoReason = createMockRes();
  await barangController.createStockOpname({ body: { id_barang: 12, lokasi: 'Gudang', stok_fisik: 5, alasan: '   ' } }, resNoReason);
  assert.equal(resNoReason.statusCode, 400);

  let rolledBack = false;
  const mockConn = {
    async beginTransaction() {},
    async rollback() { rolledBack = true; },
    async commit() {},
    release() {},
    async query() { return [[]]; }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const res404 = createMockRes();
    await barangController.createStockOpname(
      { body: { id_barang: 99999, lokasi: 'Gudang', stok_fisik: 5, alasan: 'Cek rutin' } },
      res404
    );
    assert.equal(res404.statusCode, 404);
    assert.equal(rolledBack, true);
  });
});

test('US-21 catatBarangRusak [Positif & Negatif]: kurangi stok rusak/kedaluwarsa & tolak jika melebihi stok (400)', async () => {
  const mockConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql) {
      if (sql.includes('FROM barang WHERE id_barang = ? AND is_active = 1 FOR UPDATE')) {
        return [[{ id_barang: 8, nama_barang: 'Susu UHT', barcode: 'UHT01', stok_gudang: 10, stok_swalayan: 4, stok_grosir: 0 }]];
      }
      if (sql.includes('INSERT INTO penyesuaian_stok')) {
        return [{ insertId: 44 }];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    // Positif Kedaluwarsa valid
    const resOk = createMockRes();
    await barangController.catatBarangRusak(
      {
        body: {
          id_barang: 8,
          lokasi: 'Gudang',
          jumlah: 3,
          jenis: 'Kedaluwarsa',
          tanggal_kedaluwarsa: '2026-12-31',
          alasan: 'Lewat expired kemasan'
        },
        user: { id_pengguna: 2 }
      },
      resOk
    );
    assert.equal(resOk.statusCode, 201);
    assert.equal(resOk.body.data.stok_sistem, 10);
    assert.equal(resOk.body.data.stok_fisik, 7);
    assert.equal(resOk.body.data.selisih, -3);
    assert.ok(resOk.body.data.kode_penyesuaian.startsWith('KDL-'));

    // Negatif: hapus 9 padahal stok Swalayan hanya 4 -> 400
    const resOver = createMockRes();
    await barangController.catatBarangRusak(
      { body: { id_barang: 8, lokasi: 'Swalayan', jumlah: 9, alasan: 'Kemasan penyok' } },
      resOver
    );
    assert.equal(resOver.statusCode, 400);

    // Negatif: format tanggal kedaluwarsa salah -> 400
    const resBadDate = createMockRes();
    await barangController.catatBarangRusak(
      { body: { id_barang: 8, lokasi: 'Gudang', jumlah: 1, jenis: 'Kedaluwarsa', tanggal_kedaluwarsa: '31-12-2026', alasan: 'x' } },
      resBadDate
    );
    assert.equal(resBadDate.statusCode, 400);
  });
});

test('US-21 getPeringatanStok & getRiwayatPenyesuaianStok [Positif, Negatif & No 500 Leak]', async () => {
  await withStubbedDb(
    {
      executeImpl: async () => [[
        {
          id_barang: 3,
          nama_barang: 'Gula Pasir',
          barcode: 'GP01',
          golongan: 'Sembako',
          stok_gudang: 0,
          stok_swalayan: 2,
          stok_grosir: 10,
          stok_minimal: 3,
          satuan_swalayan: 'Pcs',
          satuan_grosir: 'Dus'
        }
      ]]
    },
    async () => {
      const resWarn = createMockRes();
      await barangController.getPeringatanStok({ query: {} }, resWarn);
      assert.equal(resWarn.statusCode, 200);
      assert.equal(resWarn.body.total_peringatan, 1);
      assert.equal(resWarn.body.data[0].status_peringatan, 'Habis');
      assert.deepEqual(resWarn.body.data[0].lokasi_menipis, ['Gudang', 'Swalayan']);

      const resBadLoc = createMockRes();
      await barangController.getPeringatanStok({ query: { lokasi: 'Parkiran' } }, resBadLoc);
      assert.equal(resBadLoc.statusCode, 400);
    }
  );

  // Uji HTTP 500 tidak membocorkan error SQL mentah
  await withStubbedDb(
    {
      executeImpl: async () => {
        throw new Error('ER_INTERNAL_LEAK: secret schema leak');
      }
    },
    async () => {
      const res500 = createMockRes();
      await barangController.getRiwayatPenyesuaianStok({ query: {} }, res500);
      assert.equal(res500.statusCode, 500);
      assert.equal(JSON.stringify(res500.body).includes('ER_INTERNAL_LEAK'), false);
    }
  );
});

test('US-21 barang.routes RBAC /opname, /rusak, /peringatan-stok: izinkan Admin Gudang, blokir Kasir Swalayan (403)', async () => {
  for (const [path, method] of [
    ['/peringatan-stok', 'get'],
    ['/opname', 'get'],
    ['/opname', 'post'],
    ['/rusak', 'post']
  ]) {
    const layer = barangRoutes.stack.find((l) => l.route && l.route.path === path && l.route.methods[method]);
    assert.ok(layer, `Route ${method.toUpperCase()} ${path} harus terdaftar`);
    const rbacMw = layer.route.stack[0].handle;

    await withStubbedDb({ executeImpl: async () => [[{ nama_role: 'Admin Gudang' }]] }, async () => {
      let allowed = false;
      await rbacMw({ user: { id_role: 7 } }, createMockRes(), () => { allowed = true; });
      assert.equal(allowed, true);
    });

    await withStubbedDb({ executeImpl: async () => [[{ nama_role: 'Kasir Swalayan' }]] }, async () => {
      let allowed = false;
      const resBlocked = createMockRes();
      await rbacMw({ user: { id_role: 2 } }, resBlocked, () => { allowed = true; });
      assert.equal(allowed, false);
      assert.equal(resBlocked.statusCode, 403);
    });
  }
});
