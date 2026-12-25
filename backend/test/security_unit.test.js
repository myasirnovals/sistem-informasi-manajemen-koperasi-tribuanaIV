const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');

const db = require('../src/config/db');
const { verifyToken, authorizeRole } = require('../src/middleware/auth.middleware');
const { isAllowedCorsOrigin, securityHeaders } = require('../src/middleware/security.middleware');
const authController = require('../src/controllers/auth.controller');
const transaksiController = require('../src/controllers/transaksi.controller');
const barangController = require('../src/controllers/barang.controller');
const anggotaController = require('../src/controllers/anggota.controller');
const pembelianController = require('../src/controllers/pembelian.controller');
const supplierController = require('../src/controllers/supplier.controller');

const JWT_SECRET = process.env.JWT_SECRET || 'supersecretjwtkey_koperasi';

function createMockRes() {
  return {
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
    },
  };
}

function withStubbedDb({ executeImpl, queryImpl, getConnectionImpl }, fn) {
  const origExecute = db.execute;
  const origQuery = db.query;
  const origGetConn = db.getConnection;
  if (executeImpl) db.execute = executeImpl;
  if (queryImpl) db.query = queryImpl;
  if (getConnectionImpl) db.getConnection = getConnectionImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      db.execute = origExecute;
      db.query = origQuery;
      db.getConnection = origGetConn;
    });
}

// ============================================================================
// 1. JWT & RBAC MIDDLEWARE TESTS (Positive, Negative, Tampering, Expired, alg=none)
// ============================================================================

test('verifyToken: menolak token kosong, malformed, signature salah, expired, dan alg:none (401)', () => {
  const expiredToken = jwt.sign({ id_pengguna: 1, id_role: 1 }, JWT_SECRET, { expiresIn: -10 });
  const badSigToken = jwt.sign({ id_pengguna: 1, id_role: 1 }, 'wrong_secret_key_xyz');
  const headerNone = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payloadNone = Buffer.from(JSON.stringify({ id_pengguna: 1, id_role: 1 })).toString('base64url');
  const algNoneToken = `${headerNone}.${payloadNone}.`;

  const negativeCases = [
    { headers: {}, cookies: {} },
    { headers: { authorization: 'Bearer not-a-jwt-token' }, cookies: {} },
    { headers: { authorization: `Bearer ${badSigToken}` }, cookies: {} },
    { headers: { authorization: `Bearer ${expiredToken}` }, cookies: {} },
    { headers: { authorization: `Bearer ${algNoneToken}` }, cookies: {} },
    { headers: {}, cookies: { token: badSigToken } },
  ];

  for (const req of negativeCases) {
    const res = createMockRes();
    let calledNext = false;
    verifyToken(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, false);
    assert.equal(res.statusCode, 401);
  }
});

test('verifyToken: mengizinkan token valid via Bearer header dan HTTP-only Cookie', () => {
  const validToken = jwt.sign({ id_pengguna: 7, id_role: 2, username: 'kasir1' }, JWT_SECRET, { expiresIn: '1h' });

  for (const req of [
    { headers: { authorization: `Bearer ${validToken}` }, cookies: {} },
    { headers: {}, cookies: { token: validToken } },
  ]) {
    const res = createMockRes();
    let calledNext = false;
    verifyToken(req, res, () => {
      calledNext = true;
    });
    assert.equal(calledNext, true);
    assert.equal(req.user.id_pengguna, 7);
    assert.equal(req.user.id_role, 2);
  }
});

test('authorizeRole: menolak id_role tidak ditemukan, role salah, maupun case tidak tepat (403), dan mengizinkan role persis', async () => {
  const mw = authorizeRole(['Admin Sistem', 'Admin Gudang']);

  // Role not found -> 403
  await withStubbedDb({ executeImpl: async () => [[]] }, async () => {
    const res = createMockRes();
    let calledNext = false;
    await mw({ user: { id_role: 999 } }, res, () => { calledNext = true; });
    assert.equal(calledNext, false);
    assert.equal(res.statusCode, 403);
  });

  // Wrong role & mismatched casing -> 403
  for (const roleName of ['Kasir Swalayan', 'admin gudang']) {
    await withStubbedDb({ executeImpl: async () => [[{ nama_role: roleName }]] }, async () => {
      const res = createMockRes();
      let calledNext = false;
      await mw({ user: { id_role: 2 } }, res, () => { calledNext = true; });
      assert.equal(calledNext, false);
      assert.equal(res.statusCode, 403);
    });
  }

  // Exact matching role -> next()
  await withStubbedDb({ executeImpl: async () => [[{ nama_role: 'Admin Gudang' }]] }, async () => {
    const res = createMockRes();
    let calledNext = false;
    await mw({ user: { id_role: 7 } }, res, () => { calledNext = true; });
    assert.equal(calledNext, true);
    assert.equal(res.statusCode, 200);
  });
});

// ============================================================================
// 2. AUTH CONTROLLER: POSITIVE, NEGATIVE & SQL INJECTION PARAMETERIZATION
// ============================================================================

test('authController.login: memvalidasi input kosong (400) dan memparameterisasi payload SQLi secara aman (401)', async () => {
  const resMissing = createMockRes();
  await authController.login({ body: { username: '', password: '' } }, resMissing);
  assert.equal(resMissing.statusCode, 400);

  const sqliPayloads = [
    "' OR '1'='1",
    "admin'--",
    "admin'; DROP TABLE pengguna;--",
    "' UNION SELECT 1,2,3,4,5,6--",
  ];

  for (const payload of sqliPayloads) {
    let capturedSql = '';
    let capturedParams = [];
    await withStubbedDb(
      {
        executeImpl: async (sql, params) => {
          capturedSql = sql;
          capturedParams = params;
          return [[]];
        },
      },
      async () => {
        const res = createMockRes();
        await authController.login({ body: { username: payload, password: 'any' } }, res);
        assert.equal(res.statusCode, 401);
        assert.equal(capturedSql.includes('WHERE p.username = ?'), true);
        assert.equal(capturedSql.includes(payload), false, 'SQLi payload must NEVER be interpolated into SQL string');
        assert.deepEqual(capturedParams, [payload]);
      }
    );
  }
});

test('authController.register: validasi negatif kolom wajib/duplikat/PIN dan registrasi positif meng-hash bcrypt', async () => {
  const resIncomplete = createMockRes();
  await authController.register({ body: { username: 'baru' } }, resIncomplete);
  assert.equal(resIncomplete.statusCode, 400);

  // Duplicate username -> 400
  await withStubbedDb(
    { executeImpl: async () => [[{ username: 'existing' }]] },
    async () => {
      const res = createMockRes();
      await authController.register(
        { body: { username: 'existing', password: 'secret123', nama_pengguna: 'Test', id_role: 2 } },
        res
      );
      assert.equal(res.statusCode, 400);
    }
  );

  // Invalid supervisor PIN for Admin Sistem -> 400
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('SELECT username')) return [[]];
        if (sql.includes('FROM role')) return [[{ nama_role: 'Admin Sistem' }]];
        return [[]];
      },
    },
    async () => {
      const res = createMockRes();
      await authController.register(
        { body: { username: 'newadm', password: 'secret123', nama_pengguna: 'New Adm', id_role: 1, pin: '12' } },
        res
      );
      assert.equal(res.statusCode, 400);
    }
  );

  // Positive registration hashes password with bcrypt -> 201
  let insertedParams = null;
  await withStubbedDb(
    {
      executeImpl: async (sql, params) => {
        if (sql.includes('SELECT username')) return [[]];
        if (sql.includes('INSERT INTO pengguna')) {
          insertedParams = params;
          return [{ insertId: 42 }];
        }
        return [[]];
      },
    },
    async () => {
      const res = createMockRes();
      await authController.register(
        { body: { username: 'kasir_baru', password: 'PasswordKuat123', nama_pengguna: 'Kasir Baru', id_role: 2 } },
        res
      );
      assert.equal(res.statusCode, 201);
      assert.equal(res.body.userId, 42);
      assert.notEqual(insertedParams[1], 'PasswordKuat123');
      assert.equal(await bcrypt.compare('PasswordKuat123', insertedParams[1]), true);
    }
  );
});

test('authController.resetPassword: tolak <6 karakter, current_password salah, dan izinkan Admin Sistem reset user lain', async () => {
  const resShort = createMockRes();
  await authController.resetPassword(
    { user: { id_pengguna: 2, id_role: 2, username: 'kasir' }, body: { new_password: '123' } },
    resShort
  );
  assert.equal(resShort.statusCode, 400);

  const curHash = await bcrypt.hash('oldpass123', 10);
  // Wrong current_password for self-reset -> 401
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('FROM role')) return [[{ nama_role: 'Kasir Swalayan' }]];
        if (sql.includes('FROM pengguna')) return [[{ id_pengguna: 2, username: 'kasir', password: curHash }]];
        return [[]];
      },
    },
    async () => {
      const res = createMockRes();
      await authController.resetPassword(
        {
          user: { id_pengguna: 2, id_role: 2, username: 'kasir' },
          body: { username: 'kasir', current_password: 'salahpassword', new_password: 'newpass123' },
        },
        res
      );
      assert.equal(res.statusCode, 401);
    }
  );

  // Admin Sistem resets another user -> 200
  let updatedHash = null;
  await withStubbedDb(
    {
      executeImpl: async (sql, params) => {
        if (sql.includes('FROM role')) return [[{ nama_role: 'Admin Sistem' }]];
        if (sql.includes('FROM pengguna')) return [[{ id_pengguna: 2, username: 'kasir', password: curHash }]];
        if (sql.includes('UPDATE pengguna SET password')) {
          updatedHash = params[0];
          return [{ affectedRows: 1 }];
        }
        return [[]];
      },
    },
    async () => {
      const res = createMockRes();
      await authController.resetPassword(
        {
          user: { id_pengguna: 1, id_role: 1, username: 'admin_sistem' },
          body: { username: 'kasir', new_password: 'resetedPass99' },
        },
        res
      );
      assert.equal(res.statusCode, 200);
      assert.equal(await bcrypt.compare('resetedPass99', updatedHash), true);
    }
  );
});

// ============================================================================
// 3. TRANSAKSI & VOUCHER: BOUNDARIES + POSITIVE SWALAYAN CHECKOUT
// ============================================================================

test('transaksiController.createTransaksi: tolak payload kosong & jenis transaksi ilegal (400)', async () => {
  await withStubbedDb({ getConnectionImpl: async () => ({ release() {} }) }, async () => {
    const r1 = createMockRes();
    await transaksiController.createTransaksi({ user: { id_pengguna: 1 }, body: { jenis_transaksi: 'Swalayan', items: [] } }, r1);
    assert.equal(r1.statusCode, 400);

    const r2 = createMockRes();
    await transaksiController.createTransaksi(
      { user: { id_pengguna: 1 }, body: { jenis_transaksi: 'OnlineIlegal', items: [{ id_barang: 1, quantity: 1 }] } },
      r2
    );
    assert.equal(r2.statusCode, 400);
  });
});

test('transaksiController.createTransaksi: rollback saat qty tidak valid (0, pecahan, NaN) dan saat stok kurang', async () => {
  for (const badQty of [0, 1.5, 'abc', NaN]) {
    let rolledBack = false;
    const mockConn = {
      async beginTransaction() {},
      async commit() { throw new Error('Should not commit'); },
      async rollback() { rolledBack = true; },
      release() {},
      async execute(sql) {
        if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 10 }];
        throw new Error('Unexpected SQL: ' + sql);
      },
    };
    await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
      const res = createMockRes();
      await transaksiController.createTransaksi(
        { user: { id_pengguna: 2 }, body: { jenis_transaksi: 'Swalayan', items: [{ id_barang: 1, quantity: badQty }] } },
        res
      );
      assert.equal(res.statusCode, 400);
      assert.equal(rolledBack, true);
    });
  }

  // Insufficient stock rollback
  let stockRolledBack = false;
  const lowStockConn = {
    async beginTransaction() {},
    async commit() { throw new Error('Should not commit'); },
    async rollback() { stockRolledBack = true; },
    release() {},
    async execute(sql) {
      if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 11 }];
      if (sql.includes('FROM barang')) return [[{ id_barang: 1, nama_barang: 'Beras', stok_swalayan: 2, harga_swalayan: 15000 }]];
      return [[]];
    },
  };
  await withStubbedDb({ getConnectionImpl: async () => lowStockConn }, async () => {
    const res = createMockRes();
    await transaksiController.createTransaksi(
      { user: { id_pengguna: 2 }, body: { jenis_transaksi: 'Swalayan', items: [{ id_barang: 1, quantity: 5 }] } },
      res
    );
    assert.equal(res.statusCode, 400);
    assert.equal(stockRolledBack, true);
    assert.match(res.body.message, /Stok Swalayan tidak mencukupi/);
  });
});

test('transaksiController.createTransaksi: tolak pelanggaran batas voucher (non-anggota, <100rb, bukan kelipatan 100rb, saldo kurang)', async () => {
  const cases = [
    { nrp: null, nominal_voucher: 100000, qty: 2, harga: 60000, saldo: 200000, expectMsg: /hanya bisa digunakan oleh anggota/i },
    { nrp: '001', nominal_voucher: 100000, qty: 1, harga: 50000, saldo: 200000, expectMsg: /minimal pembelanjaan Rp 100\.000/i },
    { nrp: '001', nominal_voucher: 150000, qty: 2, harga: 100000, saldo: 300000, expectMsg: /kelipatan Rp 100\.000/i },
    { nrp: '001', nominal_voucher: 200000, qty: 1, harga: 120000, saldo: 300000, expectMsg: /melebihi total belanja/i },
    { nrp: '001', nominal_voucher: 100000, qty: 2, harga: 60000, saldo: 50000, expectMsg: /Saldo voucher anggota tidak mencukupi/i },
  ];

  for (const tc of cases) {
    let rolledBack = false;
    const mockConn = {
      async beginTransaction() {},
      async commit() { throw new Error('Should not commit invalid voucher'); },
      async rollback() { rolledBack = true; },
      release() {},
      async execute(sql) {
        if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 20 }];
        if (sql.includes('FROM barang')) return [[{ id_barang: 1, nama_barang: 'Item', stok_swalayan: 50, harga_beli: 40000, harga_swalayan: tc.harga }]];
        if (sql.includes('INSERT INTO detail_transaksi')) return [{ insertId: 1 }];
        if (sql.includes('UPDATE barang')) return [{ affectedRows: 1 }];
        if (sql.includes('FROM anggota')) return [[{ nrp: tc.nrp, saldo_voucher: String(tc.saldo) }]];
        return [[]];
      },
    };
    await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
      const res = createMockRes();
      await transaksiController.createTransaksi(
        {
          user: { id_pengguna: 2 },
          body: {
            jenis_transaksi: 'Swalayan',
            nrp: tc.nrp,
            nominal_voucher: tc.nominal_voucher,
            items: [{ id_barang: 1, quantity: tc.qty, diskon: 0 }],
          },
        },
        res
      );
      assert.equal(res.statusCode, 400);
      assert.equal(rolledBack, true);
      assert.match(res.body.message, tc.expectMsg);
    });
  }
});

test('transaksiController.createTransaksi: checkout Swalayan positif sukses commit & potong stok (201)', async () => {
  let committed = false;
  const queries = [];
  const mockConn = {
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() { throw new Error('Should not rollback'); },
    release() {},
    async execute(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 88 }];
      if (sql.includes('FROM barang')) return [[{ id_barang: 3, nama_barang: 'Minyak 2L', stok_swalayan: 20, harga_beli: 30000, harga_swalayan: 36000 }]];
      return [{ affectedRows: 1 }];
    },
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const res = createMockRes();
    await transaksiController.createTransaksi(
      {
        user: { id_pengguna: 2 },
        body: {
          jenis_transaksi: 'Swalayan',
          metode_pembayaran: 'Cash',
          items: [{ id_barang: 3, quantity: 3, diskon: 2000 }],
        },
      },
      res
    );
    assert.equal(res.statusCode, 201);
    assert.equal(committed, true);
    assert.equal(res.body.id_transaksi, 88);
    assert.equal(res.body.total_bayar, 106000);
    const updateTrx = queries.find((q) => q.sql.includes('UPDATE transaksi SET total_bayar'));
    assert.ok(updateTrx);
    assert.deepEqual(updateTrx.params, [106000, 16000, 0, 88]);
    assert.equal(queries.some((q) => q.sql.includes('INSERT INTO jurnal_akuntansi')), true);
  });
});

// ============================================================================
// 4. MASTER BARANG, ANGGOTA, & PEMBELIAN: SQLi PARAMETERIZATION & NEGATIVE CHECKS
// ============================================================================

test('barangController & anggotaController: memparameterisasi pencarian dan NRP SQLi secara aman', async () => {
  const sqliSearch = "%' OR 1=1 --";
  let seenBarangSql = [];
  await withStubbedDb(
    {
      executeImpl: async (sql, params) => {
        seenBarangSql.push({ sql, params });
        if (sql.includes('COUNT(*)')) return [[{ total: 0 }]];
        return [[]];
      },
    },
    async () => {
      const res = createMockRes();
      await barangController.getAllBarang({ query: { search: sqliSearch, page: '1', limit: '10' } }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(seenBarangSql.every((q) => !q.sql.includes(sqliSearch)), true);
      assert.equal(seenBarangSql[0].params.includes(`%${sqliSearch}%`), true);
    }
  );

  const sqliNrp = "' UNION SELECT * FROM pengguna--";
  let seenNrpParams = null;
  await withStubbedDb(
    {
      executeImpl: async (sql, params) => {
        seenNrpParams = params;
        assert.equal(sql.includes('WHERE nrp = ?'), true);
        return [[]];
      },
    },
    async () => {
      const res = createMockRes();
      await anggotaController.getAnggotaByNrp({ params: { nrp: sqliNrp } }, res);
      assert.equal(res.statusCode, 404);
      assert.deepEqual(seenNrpParams, [sqliNrp]);
    }
  );
});

test('pembelianController.createPembelian: menolak item kosong (400) dan id_barang tidak ditemukan (rollback)', async () => {
  await withStubbedDb({ getConnectionImpl: async () => ({ release() {} }) }, async () => {
    const rEmpty = createMockRes();
    await pembelianController.createPembelian(
      { user: { id_pengguna: 4 }, body: { kategori: 'Swalayan', id_supplier: 1, items: [] } },
      rEmpty
    );
    assert.equal(rEmpty.statusCode, 400);
  });

  let rolledBack = false;
  const mockConn = {
    async beginTransaction() {},
    async commit() { throw new Error('Should not commit missing barang'); },
    async rollback() { rolledBack = true; },
    release() {},
    async execute(sql) {
      if (sql.includes('INSERT INTO pembelian')) return [{ insertId: 50 }];
      if (sql.includes('SELECT nama_barang FROM barang')) return [[]];
      return [[]];
    },
  };
  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const res = createMockRes();
    await pembelianController.createPembelian(
      {
        user: { id_pengguna: 4 },
        body: { kategori: 'Swalayan', id_supplier: 1, items: [{ id_barang: 99999, jumlah: 5, harga_satuan: 1000 }] },
      },
      res
    );
    assert.equal(res.statusCode, 404);
    assert.equal(rolledBack, true);
    assert.match(res.body.message, /tidak ditemukan/);
  });
});

test('pembelian & transaksi [Issue #38]: error DB tak terduga mengembalikan 500 aman tanpa membocorkan error.message mentah', async () => {
  const mockErrConn = {
    async beginTransaction() {},
    async rollback() {},
    release() {},
    async execute() {
      throw new Error('ECONNRESET: raw SQL pool dump leaked');
    },
  };
  await withStubbedDb({ getConnectionImpl: async () => mockErrConn }, async () => {
    const rTrx = createMockRes();
    await transaksiController.createTransaksi(
      { user: { id_pengguna: 2 }, body: { jenis_transaksi: 'Swalayan', items: [{ id_barang: 1, quantity: 1 }] } },
      rTrx
    );
    assert.equal(rTrx.statusCode, 500);
    assert.equal(rTrx.body.message.includes('ECONNRESET'), false);

    const rPo = createMockRes();
    await pembelianController.createPembelian(
      { user: { id_pengguna: 4 }, body: { kategori: 'Swalayan', id_supplier: 1, items: [{ id_barang: 1, jumlah: 2, harga_satuan: 1000 }] } },
      rPo
    );
    assert.equal(rPo.statusCode, 500);
    assert.equal(rPo.body.message.includes('ECONNRESET'), false);
  });
});

test('controller static audit [TC-S3-03 / Issue #38]: seluruh controller tidak membocorkan error.message pada HTTP 500 dan selalu memakai key message', () => {
  const ctrlDir = path.resolve(__dirname, '../src/controllers');
  const files = fs.readdirSync(ctrlDir).filter((f) => f.endsWith('.js'));
  const leaks = [];

  for (const file of files) {
    const lines = fs.readFileSync(path.join(ctrlDir, file), 'utf-8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/res\.status\(500\)\.json\([^)]*(error|err)\.message/.test(line) || /res\.status\(500\)\.json\(\s*\{\s*error\s*:/.test(line)) {
        leaks.push(`${file}:${idx + 1} -> ${line.trim()}`);
      }
    });
  }

  assert.deepEqual(leaks, []);
});

test('pembelianController.createPembelian [Issue #32]: menolak jumlah <= 0, harga_satuan < 0, dan jatuh_tempo lampau (400)', async () => {
  await withStubbedDb({ getConnectionImpl: async () => ({ release() {} }) }, async () => {
    const rNegQty = createMockRes();
    await pembelianController.createPembelian(
      {
        user: { id_pengguna: 4 },
        body: { kategori: 'Swalayan', id_supplier: 1, items: [{ id_barang: 1, jumlah: -5, harga_satuan: 1000 }] },
      },
      rNegQty
    );
    assert.equal(rNegQty.statusCode, 400);

    const rNegBoth = createMockRes();
    await pembelianController.createPembelian(
      {
        user: { id_pengguna: 4 },
        body: { kategori: 'Swalayan', id_supplier: 1, items: [{ id_barang: 1, jumlah: 10, harga_satuan: -125000 }] },
      },
      rNegBoth
    );
    assert.equal(rNegBoth.statusCode, 400);

    const rPastDue = createMockRes();
    await pembelianController.createPembelian(
      {
        user: { id_pengguna: 4 },
        body: {
          kategori: 'Swalayan',
          id_supplier: 1,
          metode_pembayaran: 'Tempo',
          jatuh_tempo: '2014-03-14',
          items: [{ id_barang: 1, jumlah: 5, harga_satuan: 1000 }],
        },
      },
      rPastDue
    );
    assert.equal(rPastDue.statusCode, 400);
  });
});

test('anggotaController & supplierController [Issue #32]: menolak saldo_voucher negatif, tag XSS, dan nomor telepon berlebih (400)', async () => {
  await withStubbedDb(
    { executeImpl: async () => [[{ nrp: '001', nama: 'Budi', saldo_voucher: 100000 }]] },
    async () => {
      const rNegSaldo = createMockRes();
      await anggotaController.updateAnggota({ params: { nrp: '001' }, body: { saldo_voucher: -10000 } }, rNegSaldo);
      assert.equal(rNegSaldo.statusCode, 400);

      const rNegSimpanan = createMockRes();
      await anggotaController.updateAnggota({ params: { nrp: '001' }, body: { simpanan: -5000 } }, rNegSimpanan);
      assert.equal(rNegSimpanan.statusCode, 400);
    }
  );

  const rXss = createMockRes();
  await supplierController.createSupplier(
    { body: { nama_supplier: "<script>alert('xss')</script>", kontak: '08123456' } },
    rXss
  );
  assert.equal(rXss.statusCode, 400);

  const rLongPhone = createMockRes();
  await supplierController.createSupplier(
    { body: { nama_supplier: 'PT Valid', kontak: '08123456789012345678901234567890' } },
    rLongPhone
  );
  assert.equal(rLongPhone.statusCode, 400);
});

test('security.middleware [Issue #32]: strict CORS whitelist menolak origin arbitrer & memasang HTTP security headers', () => {
  const env = { FRONTEND_URL: 'https://koperasi-tribuana.vercel.app/' };

  assert.equal(isAllowedCorsOrigin(undefined, env), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:5173', env), true);
  assert.equal(isAllowedCorsOrigin('http://127.0.0.1:5173', env), true);
  assert.equal(isAllowedCorsOrigin('https://koperasi-tribuana.vercel.app', env), true);

  assert.equal(isAllowedCorsOrigin('https://untrusted-attacker.example', env), false);
  assert.equal(isAllowedCorsOrigin('http://localhost.evil.com', env), false);
  assert.equal(isAllowedCorsOrigin('http://127.0.0.1.evil.com', env), false);

  const headers = {};
  let nextCalled = false;
  securityHeaders(
    {},
    { setHeader(k, v) { headers[k.toLowerCase()] = v; } },
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['x-frame-options'], 'DENY');
  assert.ok(headers['content-security-policy']);
});
