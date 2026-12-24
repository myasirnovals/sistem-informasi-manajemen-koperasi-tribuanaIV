const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const db = require('../src/config/db');
const {
  buildSslConfig,
  parseDatabaseConfig,
  getJwtSecret,
  getAuthCookieOptions,
} = require('../src/config/env');
const { isAllowedCorsOrigin, getAllowedOrigins } = require('../src/middleware/security.middleware');
const authController = require('../src/controllers/auth.controller');
const voucherController = require('../src/controllers/voucher.controller');

test('parseDatabaseConfig [US-20]: membaca DB_PORT, SSL eksplisit, auto-SSL TiDB/Aiven, CA Base64, dan DATABASE_URL', () => {
  // 1. TiDB Cloud auto-SSL & custom port + serverless connection limit
  const tidbCfg = parseDatabaseConfig({
    DB_HOST: 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com',
    DB_PORT: '4000',
    DB_USER: 'admin.root',
    DB_PASSWORD: 'secret',
    DB_NAME: 'db_koperasi',
    VERCEL: '1',
  });
  assert.equal(tidbCfg.host, 'gateway01.ap-southeast-1.prod.aws.tidbcloud.com');
  assert.equal(tidbCfg.port, 4000);
  assert.equal(tidbCfg.connectionLimit, 5);
  assert.deepEqual(tidbCfg.ssl, { minVersion: 'TLSv1.2', rejectUnauthorized: true });

  // 2. Aiven MySQL dengan custom CA Base64
  const fakePem = '-----BEGIN CERTIFICATE-----\nTESTCA\n-----END CERTIFICATE-----';
  const aivenCfg = parseDatabaseConfig({
    DB_HOST: 'mysql-koperasi.a.aivencloud.com',
    DB_PORT: '18922',
    DB_USER: 'avnadmin',
    DB_PASSWORD: 'pw',
    DB_NAME: 'db_koperasi',
    DB_SSL: 'true',
    DB_SSL_CA_BASE64: Buffer.from(fakePem, 'utf8').toString('base64'),
  });
  assert.equal(aivenCfg.port, 18922);
  assert.equal(aivenCfg.ssl.ca, fakePem);
  assert.equal(aivenCfg.ssl.rejectUnauthorized, true);

  // 3. DATABASE_URL parsing
  const urlCfg = parseDatabaseConfig({
    DATABASE_URL: 'mysql://kop_user:p%40ss@metro.proxy.rlwy.net:45123/db_koperasi?ssl-mode=REQUIRED',
  });
  assert.equal(urlCfg.host, 'metro.proxy.rlwy.net');
  assert.equal(urlCfg.port, 45123);
  assert.equal(urlCfg.user, 'kop_user');
  assert.equal(urlCfg.password, 'p@ss');
  assert.equal(urlCfg.database, 'db_koperasi');
  assert.deepEqual(urlCfg.ssl, { minVersion: 'TLSv1.2', rejectUnauthorized: true });

  // 4. Local dev tanpa SSL
  const localCfg = parseDatabaseConfig({ DB_HOST: 'localhost', DB_SSL: 'false' });
  assert.equal(localCfg.port, 3306);
  assert.equal(localCfg.ssl, undefined);
  assert.equal(buildSslConfig({ DB_SSL: 'false' }, 'gateway01.prod.aws.tidbcloud.com'), undefined);
});

test('getJwtSecret & getAuthCookieOptions [US-20]: fail-fast di production tanpa JWT_SECRET & opsi cookie HTTPS konsisten', () => {
  assert.throws(
    () => getJwtSecret({ NODE_ENV: 'production', JWT_SECRET: '' }),
    /JWT_SECRET wajib dikonfigurasi/
  );
  assert.equal(
    getJwtSecret({ NODE_ENV: 'production', JWT_SECRET: 'prod_secret_key_32_chars_minimum!' }),
    'prod_secret_key_32_chars_minimum!'
  );
  assert.equal(getJwtSecret({ NODE_ENV: 'development' }), 'supersecretjwtkey_koperasi');

  const prodCookie = getAuthCookieOptions({ NODE_ENV: 'production' });
  assert.equal(prodCookie.httpOnly, true);
  assert.equal(prodCookie.secure, true);
  assert.equal(prodCookie.sameSite, 'lax');
  assert.equal(prodCookie.path, '/');
  assert.equal(prodCookie.maxAge, 24 * 60 * 60 * 1000);

  const clearCookie = getAuthCookieOptions({ NODE_ENV: 'production' }, { includeMaxAge: false });
  assert.equal('maxAge' in clearCookie, false);
  assert.equal(clearCookie.secure, true);
  assert.equal(clearCookie.sameSite, 'lax');

  // Verify authController.logout forwards matching cookie options
  let clearedName = null;
  let clearedOpts = null;
  const mockRes = {
    statusCode: 200,
    status(c) { this.statusCode = c; return this; },
    json() { return this; },
    clearCookie(name, opts) { clearedName = name; clearedOpts = opts; return this; },
  };
  authController.logout({}, mockRes);
  assert.equal(clearedName, 'token');
  assert.equal(clearedOpts.httpOnly, true);
  assert.equal(clearedOpts.path, '/');
});

test('security.middleware [US-20]: mendukung CORS_ORIGIN (tunggal), VERCEL_URL, dan tetap menolak origin ilegal', () => {
  const env = {
    CORS_ORIGIN: 'https://koperasi-tribuana.vercel.app, https://koperasi.custom.id/',
    VERCEL_URL: 'koperasi-tribuana-git-feat-us20.vercel.app',
  };
  const allowed = getAllowedOrigins(env);
  assert.equal(allowed.has('https://koperasi-tribuana.vercel.app'), true);
  assert.equal(allowed.has('https://koperasi.custom.id'), true);
  assert.equal(allowed.has('https://koperasi-tribuana-git-feat-us20.vercel.app'), true);

  assert.equal(isAllowedCorsOrigin('https://koperasi-tribuana.vercel.app', env), true);
  assert.equal(isAllowedCorsOrigin('https://koperasi-tribuana-git-feat-us20.vercel.app', env), true);
  assert.equal(isAllowedCorsOrigin('https://evil-koperasi-tribuana.vercel.app', env), false);
});

test('api/index.js & vercel.json [US-20]: entrypoint serverless valid, /api/health & /api/voucher/cron merespons via HTTP nyata', async () => {
  // Validasi struktur vercel.json
  const vercelJsonPath = path.resolve(__dirname, '../../vercel.json');
  const vercelConfig = JSON.parse(fs.readFileSync(vercelJsonPath, 'utf8'));
  assert.equal(vercelConfig.outputDirectory, 'frontend/dist');
  assert.ok(vercelConfig.rewrites.some((r) => r.source === '/api/(.*)' && r.destination === '/api/index.js'));
  assert.ok(vercelConfig.rewrites.some((r) => r.destination === '/index.html'));
  assert.ok(vercelConfig.functions['api/index.js'].includeFiles.includes('bcrypt/prebuilds'));

  // Import entrypoint serverless Vercel tanpa membuka port otomatis
  const serverlessApp = require('../../api/index.js');
  assert.equal(typeof serverlessApp, 'function');
  assert.equal(serverlessApp.get('trust proxy'), 1);

  // Jalankan server ephemeral sementara untuk membuktikan routing /api/health dan /api/voucher/cron
  const origQuery = db.query;
  const origCronSecret = process.env.CRON_SECRET;
  const origCheck = voucherController.cekDistribusiOtomatisHarian;

  const server = http.createServer(serverlessApp);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  const requestJson = (reqPath, headers = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request({ hostname: '127.0.0.1', port, path: reqPath, method: 'GET', headers }, (res) => {
        let raw = '';
        res.on('data', (chunk) => { raw += chunk; });
        res.on('end', () => {
          resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(raw) });
        });
      });
      req.on('error', reject);
      req.end();
    });

  try {
    // 1. /api/health ketika DB terhubung -> 200
    db.query = async () => [[{ ok: 1 }]];
    const okHealth = await requestJson('/api/health');
    assert.equal(okHealth.status, 200);
    assert.equal(okHealth.body.status, 'ok');
    assert.equal(okHealth.body.database, 'connected');
    assert.equal(okHealth.headers['x-content-type-options'], 'nosniff');

    // 2. /api/health ketika DB gagal -> 503
    db.query = async () => { throw new Error('ETIMEDOUT'); };
    const downHealth = await requestJson('/api/health');
    assert.equal(downHealth.status, 503);
    assert.equal(downHealth.body.database, 'disconnected');

    // 3. /api/voucher/cron tanpa secret valid -> 401; dengan Bearer CRON_SECRET -> 200
    process.env.CRON_SECRET = 'test_cron_token_123';
    let cronCalled = false;
    voucherController.cekDistribusiOtomatisHarian = async () => { cronCalled = true; };

    const unauthCron = await requestJson('/api/voucher/cron');
    assert.equal(unauthCron.status, 401);
    assert.equal(cronCalled, false);

    const authCron = await requestJson('/api/voucher/cron', { Authorization: 'Bearer test_cron_token_123' });
    assert.equal(authCron.status, 200);
    assert.equal(cronCalled, true);
  } finally {
    db.query = origQuery;
    voucherController.cekDistribusiOtomatisHarian = origCheck;
    if (origCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = origCronSecret;
    await new Promise((resolve) => server.close(resolve));
  }
});
