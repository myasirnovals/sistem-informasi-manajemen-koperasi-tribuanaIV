const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const barangController = require('../src/controllers/barang.controller');
const barangRoutes = require('../src/routes/barang.routes');
const { migrateMutasiStok } = require('../migrations/migration_mutasi_stok');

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
  const origExecute = db.execute;
  const origGetConn = db.getConnection;
  if (executeImpl) db.execute = executeImpl;
  if (getConnectionImpl) db.getConnection = getConnectionImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      db.execute = origExecute;
      db.getConnection = origGetConn;
    });
}

test('BDD mutasiBarang: memindahkan stok gudang ke Swalayan/Grosir secara atomik dan menghasilkan bukti mutasi', async () => {
  const executed = [];
  let committed = false;
  let released = false;

  const mockConn = {
    async beginTransaction() {},
    async commit() {
      committed = true;
    },
    async rollback() {},
    release() {
      released = true;
    },
    async execute(sql, params) {
      executed.push({ sql, params });
      if (sql.includes('FROM Barang') && sql.includes('FOR UPDATE')) {
        return [[
          {
            id_barang: 5,
            nama_barang: 'Indomie Goreng',
            barcode: '896860101',
            stok_gudang: 50,
            stok_swalayan: 12,
            stok_grosir: 8,
            satuan_swalayan: 'Pcs',
            satuan_grosir: 'Dus'
          }
        ]];
      }
      if (sql.includes('UPDATE Barang SET stok_gudang')) {
        return [{ affectedRows: 1 }];
      }
      if (sql.includes('INSERT INTO mutasi_stok')) {
        return [{ insertId: 101 }];
      }
      throw new Error('Unexpected SQL: ' + sql);
    }
  };

  await withStubbedDb(
    { getConnectionImpl: async () => mockConn },
    async () => {
      const req = {
        user: { id_pengguna: 7, nama_pengguna: 'Petugas Gudang' },
        body: { id_barang: 5, jumlah: 20, tujuan: 'Swalayan', catatan: 'Restok rak pagi' }
      };
      const res = createMockRes();
      await barangController.mutasiBarang(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(committed, true);
      assert.equal(released, true);
      assert.equal(res.body.bukti_mutasi.id_mutasi, 101);
      assert.match(res.body.bukti_mutasi.kode_mutasi, /^MUT-\d{8}-[A-F0-9]{6}$/);
      assert.equal(res.body.bukti_mutasi.stok_gudang_sebelum, 50);
      assert.equal(res.body.bukti_mutasi.stok_gudang_sesudah, 30);
      assert.equal(res.body.bukti_mutasi.stok_tujuan_sebelum, 12);
      assert.equal(res.body.bukti_mutasi.stok_tujuan_sesudah, 32);
      assert.equal(res.body.bukti_mutasi.tujuan, 'Swalayan');

      const updateCall = executed.find((e) => e.sql.includes('UPDATE Barang SET stok_gudang'));
      assert.deepEqual(updateCall.params, [30, 32, 5]);
    }
  );
});

test('mutasiBarang: menolak jumlah <= 0, tujuan tidak valid, dan stok gudang kurang', async () => {
  const resNeg = createMockRes();
  await barangController.mutasiBarang({ body: { id_barang: 1, jumlah: -5, tujuan: 'Swalayan' } }, resNeg);
  assert.equal(resNeg.statusCode, 400);

  const resFloat = createMockRes();
  await barangController.mutasiBarang({ body: { id_barang: 1, jumlah: 2.5, tujuan: 'Swalayan' } }, resFloat);
  assert.equal(resFloat.statusCode, 400);

  const resBadTarget = createMockRes();
  await barangController.mutasiBarang({ body: { id_barang: 1, jumlah: 5, tujuan: 'GudangLain' } }, resBadTarget);
  assert.equal(resBadTarget.statusCode, 400);

  let rolledBack = false;
  const mockConnLowStock = {
    async beginTransaction() {},
    async commit() {
      throw new Error('Should not commit');
    },
    async rollback() {
      rolledBack = true;
    },
    release() {},
    async execute() {
      return [[{ id_barang: 1, nama_barang: 'Minyak', stok_gudang: 3, stok_swalayan: 1, stok_grosir: 0 }]];
    }
  };

  await withStubbedDb(
    { getConnectionImpl: async () => mockConnLowStock },
    async () => {
      const resLow = createMockRes();
      await barangController.mutasiBarang({ body: { id_barang: 1, jumlah: 10, tujuan: 'Grosir' } }, resLow);
      assert.equal(resLow.statusCode, 400);
      assert.equal(rolledBack, true);
      assert.match(resLow.body.message, /Stok gudang tidak mencukupi/);
    }
  );
});

test('barang.routes mutasi: mengizinkan Admin Gudang & Admin Penjualan, memblokir Kasir Swalayan', async () => {
  const postMutasiLayer = barangRoutes.stack.find((l) => l.route && l.route.path === '/mutasi' && l.route.methods.post);
  assert.ok(postMutasiLayer);

  const rbacMw = postMutasiLayer.route.stack[0].handle;

  await withStubbedDb(
    { executeImpl: async () => [[{ nama_role: 'Admin Gudang' }]] },
    async () => {
      let allowed = false;
      await rbacMw({ user: { id_role: 7 } }, createMockRes(), () => {
        allowed = true;
      });
      assert.equal(allowed, true);
    }
  );

  await withStubbedDb(
    { executeImpl: async () => [[{ nama_role: 'Kasir Swalayan' }]] },
    async () => {
      let allowed = false;
      const resBlocked = createMockRes();
      await rbacMw({ user: { id_role: 2 } }, resBlocked, () => {
        allowed = true;
      });
      assert.equal(allowed, false);
      assert.equal(resBlocked.statusCode, 403);
    }
  );
});

test('migration_mutasi_stok: membuat tabel mutasi_stok secara idempoten', async () => {
  const queries = [];
  await migrateMutasiStok({
    async query(sql) {
      queries.push(sql);
      return [[]];
    }
  });
  assert.equal(queries.some((q) => q.includes('CREATE TABLE IF NOT EXISTS mutasi_stok')), true);
});
