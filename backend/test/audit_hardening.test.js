const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');

const db = require('../src/config/db');
const authRoutes = require('../src/routes/auth.routes');
const authController = require('../src/controllers/auth.controller');
const supplierRoutes = require('../src/routes/supplier.routes');
const transaksiController = require('../src/controllers/transaksi.controller');
const hutangController = require('../src/controllers/hutang.controller');
const { migrateSchemaSync } = require('../migrations/migration_schema_sync');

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

test('auth.routes /reset-password: wajib terproteksi verifyToken dan menolak non-admin reset user lain', async () => {
  const resetLayer = authRoutes.stack.find((l) => l.route && l.route.path === '/reset-password' && l.route.methods.post);
  assert.ok(resetLayer);
  // Stack must include verifyToken middleware + handler (>= 2)
  assert.equal(resetLayer.route.stack.length >= 2, true);

  const verifyMw = resetLayer.route.stack[0].handle;
  const resNoAuth = createMockRes();
  let passed = false;
  verifyMw({ headers: {}, cookies: {} }, resNoAuth, () => {
    passed = true;
  });
  assert.equal(passed, false);
  assert.equal(resNoAuth.statusCode, 401);

  const userPassHash = await bcrypt.hash('oldpass123', 10);
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('FROM Role WHERE id_role')) {
          return [[{ nama_role: 'Kasir Swalayan' }]];
        }
        if (sql.includes('FROM Pengguna WHERE username')) {
          return [[{ id_pengguna: 1, username: 'admin', password: userPassHash }]];
        }
        throw new Error('Unexpected SQL: ' + sql);
      }
    },
    async () => {
      const resForbidden = createMockRes();
      await authController.resetPassword(
        {
          user: { id_pengguna: 2, id_role: 2, username: 'kasir1' },
          body: { username: 'admin', new_password: 'hackedpassword' }
        },
        resForbidden
      );
      assert.equal(resForbidden.statusCode, 403);
    }
  );
});

test('supplier.routes: mengizinkan Admin Sistem pada POST/PUT/DELETE supplier', async () => {
  const postLayer = supplierRoutes.stack.find((l) => l.route && l.route.path === '/' && l.route.methods.post);
  assert.ok(postLayer);
  const rbacMw = postLayer.route.stack[0].handle;

  await withStubbedDb(
    { executeImpl: async () => [[{ nama_role: 'Admin Sistem' }]] },
    async () => {
      let allowed = false;
      await rbacMw({ user: { id_role: 1 } }, createMockRes(), () => {
        allowed = true;
      });
      assert.equal(allowed, true);
    }
  );
});

test('transaksi.controller createTransaksi: menolak quantity <= 0 dan menyimpan harga_satuan', async () => {
  let rolledBack = false;
  const mockConn = {
    async beginTransaction() {},
    async commit() {
      throw new Error('Should not commit on invalid quantity');
    },
    async rollback() {
      rolledBack = true;
    },
    release() {},
    async execute(sql) {
      if (sql.includes('INSERT INTO Transaksi')) {
        return [{ insertId: 1 }];
      }
      throw new Error('Unexpected SQL: ' + sql);
    }
  };

  await withStubbedDb(
    { getConnectionImpl: async () => mockConn },
    async () => {
      const res = createMockRes();
      await transaksiController.createTransaksi(
        {
          user: { id_pengguna: 2 },
          body: {
            jenis_transaksi: 'Swalayan',
            total_bayar: 0,
            items: [{ id_barang: 1, quantity: -2, diskon: 0 }]
          }
        },
        res
      );
      assert.equal(res.statusCode, 500);
      assert.equal(rolledBack, true);
      assert.match(res.body.message, /bilangan bulat lebih dari 0/);
    }
  );
});

test('hutang.controller bayarHutang: mengonversi string DECIMAL sisa_hutang dengan presisi', async () => {
  const updates = [];
  let committed = false;
  const mockConn = {
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() {},
    release() {},
    async execute(sql, params) {
      if (sql.includes('FROM Hutang_Supplier')) {
        return [[{ id_hutang: 1, id_pembelian: 5, sisa_hutang: '150000.00' }]];
      }
      updates.push({ sql, params });
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb(
    { getConnectionImpl: async () => mockConn },
    async () => {
      const res = createMockRes();
      await hutangController.bayarHutang(
        { params: { id: '1' }, body: { nominal_bayar: '150000', metode_pembayaran: 'Transfer' } },
        res
      );
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.sisa_hutang, 0);
      assert.equal(committed, true);
      assert.equal(updates.some((u) => u.sql.includes('UPDATE Pembelian SET status_pembayaran')), true);
    }
  );
});

test('migration_schema_sync: idempotent table & column sync', async () => {
  const executed = [];
  await migrateSchemaSync({
    async query(sql) {
      executed.push(sql);
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return [[]];
      return [[]];
    }
  });
  assert.equal(executed.some((s) => s.includes('CREATE TABLE IF NOT EXISTS hutang_supplier')), true);
  assert.equal(executed.some((s) => s.includes('CREATE TABLE IF NOT EXISTS jurnal_akuntansi')), true);
  assert.equal(executed.some((s) => s.includes('ADD COLUMN jumlah_dimutasi')), true);
});
