const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');

const db = require('../src/config/db');
const supervisorPin = require('../src/utils/supervisorPin');
const authController = require('../src/controllers/auth.controller');
const userController = require('../src/controllers/user.controller');
const transaksiController = require('../src/controllers/transaksi.controller');
const { migrateVoidSecurity } = require('../migrations/migration_void_security');

/**
 * Create a lightweight Express response mock for controller unit tests.
 */
function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    cookies: {},
    clearedCookies: [],
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    cookie(name, val, opts) {
      this.cookies[name] = { val, opts };
      return this;
    },
    clearCookie(name) {
      this.clearedCookies.push(name);
      return this;
    }
  };
  return res;
}

/**
 * Helper to temporarily stub db.execute and db.getConnection within a test.
 */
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

test('supervisorPin helper: validates role eligibility and PIN format', async () => {
  assert.equal(supervisorPin.isSupervisorRoleName('Admin Sistem'), true);
  assert.equal(supervisorPin.isSupervisorRoleName('Supervisor'), true);
  assert.equal(supervisorPin.isSupervisorRoleName('Kasir Swalayan'), false);

  const shortPin = await supervisorPin.validateAndHashPin('123');
  assert.equal(shortPin.valid, false);

  const spacePin = await supervisorPin.validateAndHashPin('12 34');
  assert.equal(spacePin.valid, false);

  const validPin = await supervisorPin.validateAndHashPin('654321');
  assert.equal(validPin.valid, true);
  assert.equal(await bcrypt.compare('654321', validPin.hashedPin), true);
});

test('supervisorPin helper: verifies PIN alone or with username/id_supervisor', async () => {
  const hash1 = await bcrypt.hash('112233', 10);
  const hash2 = await bcrypt.hash('445566', 10);

  const mockExec = {
    async execute(sql, params) {
      assert.match(sql, /LOWER\(r\.nama_role\) IN \('admin sistem', 'supervisor'\)/);
      const rows = [
        { id_pengguna: 1, username: 'admin_sistem', nama_pengguna: 'Admin', pin: hash1, nama_role: 'Admin Sistem' },
        { id_pengguna: 8, username: 'spv_1', nama_pengguna: 'Supervisor 1', pin: hash2, nama_role: 'Supervisor' }
      ];
      if (params.length > 0 && sql.includes('p.username = ?')) {
        return [rows.filter((r) => r.username === params[params.length - 1])];
      }
      return [rows];
    }
  };

  // Match by PIN only (finds second supervisor)
  const okOnlyPin = await supervisorPin.verifySupervisorPin({ executor: mockExec, pin: '445566' });
  assert.equal(okOnlyPin.valid, true);
  assert.equal(okOnlyPin.supervisor.id_pengguna, 8);

  // Match by PIN + username
  const okWithUser = await supervisorPin.verifySupervisorPin({ executor: mockExec, pin: '112233', username: 'admin_sistem' });
  assert.equal(okWithUser.valid, true);
  assert.equal(okWithUser.supervisor.id_pengguna, 1);

  // Wrong PIN
  const wrong = await supervisorPin.verifySupervisorPin({ executor: mockExec, pin: '000000' });
  assert.equal(wrong.valid, false);
  assert.equal(wrong.status, 403);

  // Empty PIN
  const empty = await supervisorPin.verifySupervisorPin({ executor: mockExec, pin: '' });
  assert.equal(empty.valid, false);
  assert.equal(empty.status, 400);
});

test('authController.login: strips password and pin hash from response', async () => {
  const pwHash = await bcrypt.hash('secret123', 10);
  const pinHash = await bcrypt.hash('998877', 10);

  await withStubbedDb(
    {
      executeImpl: async () => [[
        {
          id_pengguna: 1,
          username: 'admin_sistem',
          password: pwHash,
          pin: pinHash,
          nama_pengguna: 'Admin Utama',
          id_role: 1,
          nama_role: 'Admin Sistem'
        }
      ]]
    },
    async () => {
      const req = { body: { username: 'admin_sistem', password: 'secret123' } };
      const res = createMockRes();
      await authController.login(req, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.user.password, undefined);
      assert.equal(res.body.user.pin, undefined);
      assert.equal(res.body.user.has_pin, true);
    }
  );
});

test('userController.updateSupervisorPin: rejects non-supervisor and hashes PIN for Admin Sistem', async () => {
  // Case 1: Kasir role cannot have supervisor PIN
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('FROM pengguna WHERE id_pengguna')) {
          return [[{ id_pengguna: 2, id_role: 2 }]];
        }
        if (sql.includes('FROM role WHERE id_role')) {
          return [[{ nama_role: 'Kasir Swalayan' }]];
        }
        throw new Error('Unexpected SQL: ' + sql);
      }
    },
    async () => {
      const req = { params: { id: '2' }, body: { pin: '123456' } };
      const res = createMockRes();
      await userController.updateSupervisorPin(req, res);
      assert.equal(res.statusCode, 400);
      assert.match(res.body.message, /Admin Sistem atau Supervisor/);
    }
  );

  // Case 2: Admin Sistem PIN is hashed and saved
  let savedPinHash = null;
  await withStubbedDb(
    {
      executeImpl: async (sql, params) => {
        if (sql.includes('FROM pengguna WHERE id_pengguna')) {
          return [[{ id_pengguna: 1, id_role: 1 }]];
        }
        if (sql.includes('FROM role WHERE id_role')) {
          return [[{ nama_role: 'Admin Sistem' }]];
        }
        if (sql.includes('UPDATE pengguna SET pin = ?')) {
          savedPinHash = params[0];
          return [{ affectedRows: 1 }];
        }
        throw new Error('Unexpected SQL: ' + sql);
      }
    },
    async () => {
      const req = { params: { id: '1' }, body: { pin: '789012' } };
      const res = createMockRes();
      await userController.updateSupervisorPin(req, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.has_pin, true);
      assert.notEqual(savedPinHash, '789012');
      assert.equal(await bcrypt.compare('789012', savedPinHash), true);
    }
  );
});

test('BDD voidItemKeranjang: authorizes valid supervisor PIN and inserts hashed supervisor_pin into void_log', async () => {
  const spvPinHash = await bcrypt.hash('246810', 10);
  const insertedLogs = [];

  await withStubbedDb(
    {
      executeImpl: async (sql, params) => {
        if (sql.includes('FROM barang WHERE id_barang')) {
          return [[{ id_barang: 15 }]];
        }
        if (sql.includes('FROM pengguna p')) {
          return [[{ id_pengguna: 1, username: 'admin_sistem', nama_pengguna: 'Admin Utama', pin: spvPinHash, nama_role: 'Admin Sistem' }]];
        }
        if (sql.includes('INSERT INTO void_log')) {
          insertedLogs.push(params);
          return [{ insertId: 42 }];
        }
        throw new Error('Unexpected SQL: ' + sql);
      }
    },
    async () => {
      const req = {
        user: { id_pengguna: 2, id_role: 2, username: 'kasir_swalayan' },
        body: {
          id_barang: 15,
          alasan: 'Salah scan barcode',
          supervisor_pin: '246810',
          nominal_batal: 15000
        }
      };
      const res = createMockRes();
      await transaksiController.voidItemKeranjang(req, res);

      assert.equal(res.statusCode, 201);
      assert.equal(res.body.authorized, true);
      assert.equal(res.body.data.id_void, 42);
      assert.equal(res.body.data.id_transaksi, null);
      assert.equal(res.body.data.id_barang, 15);
      assert.equal(res.body.data.id_kasir, 2);
      assert.equal(res.body.data.id_otorisator, 1);
      assert.equal(res.body.data.supervisor_pin, undefined);

      // Verify void_log received hashed PIN (not plaintext)
      assert.equal(insertedLogs.length, 1);
      const [idTrx, idBrg, idKasir, idOtorisator, alasan, storedPin, nominal] = insertedLogs[0];
      assert.equal(idTrx, null);
      assert.equal(idBrg, 15);
      assert.equal(idKasir, 2);
      assert.equal(idOtorisator, 1);
      assert.equal(alasan, 'Salah scan barcode');
      assert.notEqual(storedPin, '246810');
      assert.equal(storedPin, spvPinHash);
      assert.equal(nominal, 15000);
    }
  );
});

test('BDD voidItemKeranjang: rejects invalid PIN or missing alasan without writing void_log', async () => {
  const spvPinHash = await bcrypt.hash('246810', 10);
  let insertCalled = false;

  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('FROM barang WHERE id_barang')) {
          return [[{ id_barang: 15 }]];
        }
        if (sql.includes('FROM pengguna p')) {
          return [[{ id_pengguna: 1, username: 'admin_sistem', nama_pengguna: 'Admin Utama', pin: spvPinHash, nama_role: 'Admin Sistem' }]];
        }
        if (sql.includes('INSERT INTO void_log')) {
          insertCalled = true;
          return [{ insertId: 99 }];
        }
        throw new Error('Unexpected SQL: ' + sql);
      }
    },
    async () => {
      // Invalid PIN
      const resBadPin = createMockRes();
      await transaksiController.voidItemKeranjang(
        {
          user: { id_pengguna: 2 },
          body: { id_barang: 15, alasan: 'Salah input', supervisor_pin: '000000', nominal_batal: 5000 }
        },
        resBadPin
      );
      assert.equal(resBadPin.statusCode, 403);
      assert.equal(insertCalled, false);

      // Missing alasan
      const resNoReason = createMockRes();
      await transaksiController.voidItemKeranjang(
        {
          user: { id_pengguna: 2 },
          body: { id_barang: 15, alasan: '   ', supervisor_pin: '246810', nominal_batal: 5000 }
        },
        resNoReason
      );
      assert.equal(resNoReason.statusCode, 400);
      assert.equal(insertCalled, false);
    }
  );
});

test('voidTransaksi: verifies supervisor PIN, restores stock + voucher, and records void_log', async () => {
  const spvPinHash = await bcrypt.hash('555666', 10);
  const queries = [];
  let committed = false;
  let released = false;

  const mockConn = {
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() {},
    release() { released = true; },
    async execute(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('SELECT * FROM transaksi WHERE id_transaksi')) {
        return [[{
          id_transaksi: 10,
          jenis_transaksi: 'Swalayan',
          total_bayar: 150000,
          dibayar_voucher: 100000,
          nrp: '123456',
          id_pengguna: 2
        }]];
      }
      if (sql.includes('SELECT * FROM detail_transaksi')) {
        return [[{ id_barang: 7, quantity_barang: 3 }]];
      }
      if (sql.includes('INSERT INTO void_log')) {
        return [{ insertId: 77 }];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('FROM pengguna p')) {
          return [[{ id_pengguna: 1, username: 'admin_sistem', nama_pengguna: 'Admin Utama', pin: spvPinHash, nama_role: 'Admin Sistem' }]];
        }
        throw new Error('Unexpected db.execute SQL: ' + sql);
      },
      getConnectionImpl: async () => mockConn
    },
    async () => {
      const req = {
        params: { id: '10' },
        user: { id_pengguna: 2 },
        body: { supervisor_pin: '555666', alasan: 'Pembatalan nota salah' }
      };
      const res = createMockRes();
      await transaksiController.voidTransaksi(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.id_void, 77);
      assert.equal(committed, true);
      assert.equal(released, true);
      assert.equal(queries.some((q) => q.sql.includes('SELECT id_barang FROM barang WHERE id_barang = ? FOR UPDATE')), true);
      assert.equal(queries.some((q) => q.sql.includes('SELECT nrp FROM anggota WHERE nrp = ? FOR UPDATE')), true);
      assert.equal(queries.some((q) => q.sql.includes('UPDATE barang SET stok_swalayan')), true);
      assert.equal(queries.some((q) => q.sql.includes('UPDATE anggota SET saldo_voucher = saldo_voucher + ?')), true);
      assert.equal(
        queries.some((q) => q.sql.includes("UPDATE transaksi SET status = 'Dibatalkan'")),
        true,
        'Void harus menggunakan status Dibatalkan tanpa menolkan total_bayar historis'
      );
      const voidInsert = queries.find((q) => q.sql.includes('INSERT INTO void_log'));
      assert.ok(voidInsert);
      assert.equal(voidInsert.params[0], 10); // id_transaksi
      assert.equal(voidInsert.params[1], 7);  // id_barang
      assert.equal(voidInsert.params[5], spvPinHash); // hashed PIN
      assert.equal(voidInsert.params[6], 150000); // nominal_batal
    }
  );
});

test('voidTransaksi [US-22 #28]: menolak transaksi yang sudah berstatus Dibatalkan (400)', async () => {
  const spvPinHash = await bcrypt.hash('555666', 10);
  let rolledBack = false;
  const mockConn = {
    async beginTransaction() {},
    async commit() { throw new Error('Should not commit duplicate void'); },
    async rollback() { rolledBack = true; },
    release() {},
    async execute(sql) {
      if (sql.includes('SELECT * FROM transaksi WHERE id_transaksi')) {
        return [[{ id_transaksi: 10, status: 'Dibatalkan', total_bayar: 150000 }]];
      }
      return [[]];
    }
  };

  await withStubbedDb(
    {
      executeImpl: async () => [[{ id_pengguna: 1, username: 'admin_sistem', pin: spvPinHash, nama_role: 'Admin Sistem' }]],
      getConnectionImpl: async () => mockConn
    },
    async () => {
      const res = createMockRes();
      await transaksiController.voidTransaksi(
        { params: { id: '10' }, body: { supervisor_pin: '555666', alasan: 'Double void' } },
        res
      );
      assert.equal(res.statusCode, 400);
      assert.equal(rolledBack, true);
    }
  );
});

test('getVoidLogs: returns void_log entries without supervisor_pin hash', async () => {
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        assert.equal(sql.includes('v.supervisor_pin'), false);
        return [[{
          id_void: 1,
          id_transaksi: null,
          id_barang: 15,
          alasan: 'Salah scan',
          nominal_batal: '15000.00',
          nama_kasir: 'Kasir Swalayan 1',
          nama_otorisator: 'Admin Sistem Utama'
        }]];
      }
    },
    async () => {
      const res = createMockRes();
      await transaksiController.getVoidLogs({}, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.length, 1);
      assert.equal(res.body[0].supervisor_pin, undefined);
    }
  );
});

test('migration_void_security: creates pin column and void_log table idempotently', async () => {
  const executed = [];
  const mockConn = {
    async query(sql, params) {
      executed.push({ sql, params });
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [[]]; // simulate column missing
      }
      if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
        return [[]]; // simulate void_log table missing
      }
      return [[]];
    }
  };

  await migrateVoidSecurity(mockConn);
  assert.equal(executed.some((q) => q.sql.includes('ALTER TABLE pengguna ADD COLUMN pin')), true);
  assert.equal(executed.some((q) => q.sql.includes('CREATE TABLE void_log')), true);
});
