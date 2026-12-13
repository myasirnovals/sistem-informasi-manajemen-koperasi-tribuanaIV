const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');

const db = require('../src/config/db');
const authController = require('../src/controllers/auth.controller');
const authMiddleware = require('../src/middleware/auth.middleware');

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
    }
  };
}

function withStubbedExecute(executeImpl, fn) {
  const orig = db.execute;
  db.execute = executeImpl;
  return Promise.resolve().then(fn).finally(() => {
    db.execute = orig;
  });
}

test('authController.login [Positif & Negatif]: valid login set cookie; input kosong 400; user/password salah 401', async () => {
  const hash = await bcrypt.hash('admin', 10);

  // Negatif: input kosong
  const resEmpty = createMockRes();
  await authController.login({ body: { username: '', password: '' } }, resEmpty);
  assert.equal(resEmpty.statusCode, 400);

  // Negatif: username tidak ditemukan
  await withStubbedExecute(async () => [[]], async () => {
    const resNotFound = createMockRes();
    await authController.login({ body: { username: 'ghost', password: 'admin' } }, resNotFound);
    assert.equal(resNotFound.statusCode, 401);
  });

  // Negatif: password salah
  await withStubbedExecute(
    async () => [[{ id_pengguna: 1, username: 'admin_sistem', password: hash, pin: null, id_role: 1, nama_role: 'Admin Sistem' }]],
    async () => {
      const resWrong = createMockRes();
      await authController.login({ body: { username: 'admin_sistem', password: 'wrong' } }, resWrong);
      assert.equal(resWrong.statusCode, 401);
    }
  );

  // Positif: login valid
  await withStubbedExecute(
    async () => [[{ id_pengguna: 1, username: 'admin_sistem', password: hash, pin: null, nama_pengguna: 'Admin', id_role: 1, nama_role: 'Admin Sistem' }]],
    async () => {
      const resOk = createMockRes();
      await authController.login({ body: { username: 'admin_sistem', password: 'admin' } }, resOk);
      assert.equal(resOk.statusCode, 200);
      assert.ok(resOk.cookies.token);
      assert.equal(resOk.body.user.password, undefined);
      assert.equal(resOk.body.user.pin, undefined);
      assert.equal(resOk.body.user.has_pin, false);
    }
  );
});

test('authController.register [Positif & Negatif]: wajib lengkap 400, duplikat username 400, pendaftaran valid 201', async () => {
  // Negatif: field tidak lengkap
  const resMissing = createMockRes();
  await authController.register({ body: { username: 'baru' } }, resMissing);
  assert.equal(resMissing.statusCode, 400);

  // Negatif: username sudah terdaftar
  await withStubbedExecute(async () => [[{ username: 'admin_sistem' }]], async () => {
    const resDup = createMockRes();
    await authController.register(
      { body: { username: 'admin_sistem', password: '123', nama_pengguna: 'Dup', id_role: 2 } },
      resDup
    );
    assert.equal(resDup.statusCode, 400);
  });

  // Positif: pendaftaran valid
  await withStubbedExecute(
    async (sql) => {
      if (sql.includes('SELECT username FROM Pengguna')) return [[]];
      if (sql.includes('INSERT INTO Pengguna')) return [{ insertId: 12 }];
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      const resOk = createMockRes();
      await authController.register(
        { body: { username: 'kasir_baru', password: 'password123', nama_pengguna: 'Kasir Baru', id_role: 2 } },
        resOk
      );
      assert.equal(resOk.statusCode, 201);
      assert.equal(resOk.body.userId, 12);
    }
  );
});

test('authController.logout: menghapus cookie token', () => {
  const res = createMockRes();
  authController.logout({}, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.clearedCookies, ['token']);
});

test('auth.middleware [Positif & Negatif]: verifyToken, verifyAdmin, authorizeRole', async () => {
  // verifyToken tanpa token -> 401
  const resNoTok = createMockRes();
  authMiddleware.verifyToken({ headers: {}, cookies: {} }, resNoTok, () => {
    throw new Error('Should not call next');
  });
  assert.equal(resNoTok.statusCode, 401);

  // verifyToken token rusak -> 401
  const resBadTok = createMockRes();
  authMiddleware.verifyToken({ headers: { authorization: 'Bearer invalid.jwt.token' }, cookies: {} }, resBadTok, () => {
    throw new Error('Should not call next');
  });
  assert.equal(resBadTok.statusCode, 401);

  // verifyToken valid -> next()
  const validJwt = jwt.sign(
    { id_pengguna: 1, id_role: 1, username: 'admin_sistem' },
    process.env.JWT_SECRET || 'supersecretjwtkey_koperasi'
  );
  const reqValid = { headers: {}, cookies: { token: validJwt } };
  let tokenNext = false;
  authMiddleware.verifyToken(reqValid, createMockRes(), () => {
    tokenNext = true;
  });
  assert.equal(tokenNext, true);
  assert.equal(reqValid.user.username, 'admin_sistem');

  // verifyAdmin: kasir & Admin Order (non-superadmin) ditolak 403, hanya Admin Sistem lolos
  for (const deniedRole of ['Kasir Swalayan', 'Admin Order', 'Admin Gudang', 'Admin Pembelian']) {
    await withStubbedExecute(async () => [[{ nama_role: deniedRole }]], async () => {
      const resDenied = createMockRes();
      await authMiddleware.verifyAdmin({ user: { id_role: 5 } }, resDenied, () => {
        throw new Error(`Role ${deniedRole} should not pass verifyAdmin`);
      });
      assert.equal(resDenied.statusCode, 403);
    });
  }

  await withStubbedExecute(async () => [[{ nama_role: 'Admin Sistem' }]], async () => {
    let adminNext = false;
    await authMiddleware.verifyAdmin({ user: { id_role: 1 } }, createMockRes(), () => {
      adminNext = true;
    });
    assert.equal(adminNext, true);
  });
});

test('pembelian.routes & anggota.routes [Issue #32]: Kasir Swalayan ditolak 403 pada GET /pembelian & GET /anggota/rekap-voucher', async () => {
  const pembelianRouter = require('../src/routes/pembelian.routes');
  const anggotaRouter = require('../src/routes/anggota.routes');

  const getRouteMiddlewares = (router, method, path) => {
    const layer = router.stack.find((l) => l.route && l.route.path === path && l.route.methods[method]);
    assert.ok(layer, `Route ${method.toUpperCase()} ${path} must exist`);
    return layer.route.stack.map((s) => s.handle);
  };

  const kasirToken = jwt.sign(
    { id_pengguna: 2, id_role: 2, username: 'kasir_swalayan' },
    process.env.JWT_SECRET || 'supersecretjwtkey_koperasi'
  );

  for (const [router, path] of [
    [pembelianRouter, '/'],
    [anggotaRouter, '/rekap-voucher']
  ]) {
    const handlers = getRouteMiddlewares(router, 'get', path);
    const req = { headers: { authorization: `Bearer ${kasirToken}` }, cookies: {} };
    const res = createMockRes();

    await withStubbedExecute(async () => [[{ nama_role: 'Kasir Swalayan' }]], async () => {
      let idx = 0;
      const runNext = async () => {
        const fn = handlers[idx++];
        if (!fn) return;
        await fn(req, res, runNext);
      };
      await runNext();
    });

    assert.equal(res.statusCode, 403, `Kasir must receive 403 on GET ${path}`);
  }
});
