const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('child_process');
const path = require('path');

const BACKEND_DIR = path.resolve(__dirname, '../..');
require(path.join(BACKEND_DIR, 'node_modules/dotenv')).config({ path: path.join(BACKEND_DIR, '.env') });

const jwt = require(path.join(BACKEND_DIR, 'node_modules/jsonwebtoken'));
const mysql = require(path.join(BACKEND_DIR, 'node_modules/mysql2/promise'));

const PORT = process.env.PORT || 3000;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SECRET = process.env.JWT_SECRET || 'supersecretjwtkey_koperasi';

let srv = null;
let srvLogs = '';
let dbConn = null;
const securityFindings = [];

function recordFinding(category, severity, detail) {
  securityFindings.push({ category, severity, detail });
  console.log(`[SECURITY AUDIT][${severity}] ${category}: ${detail}`);
}

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/`);
      if (r.ok) return;
    } catch (_) {}
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`Express server failed to start within ${timeoutMs}ms:\n${srvLogs.slice(-1200)}`);
}

async function api(method, urlPath, { token, headers: extraHeaders = {}, body, rawBody } = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}
  return { status: res.status, headers: res.headers, json, text };
}

function signRoleToken(id_pengguna, username, id_role) {
  return jwt.sign({ id_pengguna, username, id_role }, SECRET, { expiresIn: '1h' });
}

test.before(async () => {
  dbConn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'db_koperasi',
  });

  srv = spawn(process.execPath, ['src/index.js'], {
    cwd: BACKEND_DIR,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stdout.on('data', (d) => { srvLogs += d.toString(); });
  srv.stderr.on('data', (d) => { srvLogs += d.toString(); });
  await waitForServer();
});

test.after(async () => {
  if (securityFindings.length > 0) {
    console.log('\n=== DEFENSIVE SECURITY AUDIT FINDINGS SUMMARY ===');
    for (const f of securityFindings) {
      console.log(`- [${f.severity}] ${f.category}: ${f.detail}`);
    }
  }
  if (srv && !srv.killed) {
    srv.kill('SIGTERM');
    await new Promise((res) => setTimeout(res, 400));
    if (!srv.killed) srv.kill('SIGKILL');
  }
  if (dbConn) await dbConn.end();
});

// ============================================================================
// A. LIVE SQL INJECTION RESILIENCE TESTS
// ============================================================================

test('A. Live SQLi resilience: login, barang search, anggota NRP, laporan bulanan, riwayat belanja NRP', async () => {
  const adminToken = signRoleToken(1, 'admin_sistem', 1);
  const [[{ cnt: beforeBarang }]] = await dbConn.query('SELECT COUNT(*) AS cnt FROM barang');
  const [[{ cnt: beforeTrx }]] = await dbConn.query('SELECT COUNT(*) AS cnt FROM transaksi');

  for (const sqli of ["' OR '1'='1", "admin'--", "'; DROP TABLE barang;--"]) {
    const rLogin = await api('POST', '/api/auth/login', {
      body: { username: sqli, password: 'x' },
    });
    assert.equal(rLogin.status, 401);
  }

  const rBarang = await api('GET', '/api/barang?search=' + encodeURIComponent("%' OR 1=1--"), { token: adminToken });
  assert.equal(rBarang.status, 200);
  assert.ok(Array.isArray(rBarang.json.data) ? rBarang.json.data.length === 0 : true);

  const rAnggota = await api('GET', '/api/anggota/' + encodeURIComponent("001' OR '1'='1"), { token: adminToken });
  assert.equal(rAnggota.status, 404);

  const rBulanan = await api('GET', '/api/laporan/bulanan?bulan=' + encodeURIComponent("7' OR 1=1--") + '&tahun=2026', {
    token: adminToken,
  });
  assert.equal(rBulanan.status, 400);

  const rRiwayat = await api(
    'GET',
    '/api/laporan/riwayat-belanja-anggota?search=' + encodeURIComponent("' UNION SELECT 1,2,3--"),
    { token: adminToken }
  );
  assert.equal(rRiwayat.status, 200);

  const [[{ cnt: afterBarang }]] = await dbConn.query('SELECT COUNT(*) AS cnt FROM barang');
  const [[{ cnt: afterTrx }]] = await dbConn.query('SELECT COUNT(*) AS cnt FROM transaksi');
  assert.equal(afterBarang, beforeBarang);
  assert.equal(afterTrx, beforeTrx);
});

// ============================================================================
// B. LIVE AUTH & JWT TAMPERING TESTS
// ============================================================================

test('B. Live Auth & JWT tampering: tolak request tanpa token, salah signature, expired, dan alg:none (401)', async () => {
  const routes = [
    ['GET', '/api/dashboard'],
    ['GET', '/api/barang'],
    ['GET', '/api/barang/mutasi'],
    ['GET', '/api/users'],
    ['GET', '/api/supplier'],
    ['GET', '/api/hutang'],
    ['GET', '/api/anggota'],
    ['GET', '/api/laporan/harian'],
    ['POST', '/api/laporan/shu'],
    ['POST', '/api/auth/reset-password'],
  ];

  for (const [m, p] of routes) {
    const r = await api(m, p);
    assert.equal(r.status, 401, `Unauth ${m} ${p} should be 401`);
  }

  const badSig = jwt.sign({ id_pengguna: 1, id_role: 1 }, 'attacker_secret');
  const expired = jwt.sign({ id_pengguna: 1, id_role: 1 }, SECRET, { expiresIn: -60 });
  const algNone =
    Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') +
    '.' +
    Buffer.from(JSON.stringify({ id_pengguna: 1, id_role: 1 })).toString('base64url') +
    '.';

  for (const tok of [badSig, expired, algNone, 'invalid.jwt']) {
    const r = await api('GET', '/api/users', { token: tok });
    assert.equal(r.status, 401);
  }
});

// ============================================================================
// C. LIVE RBAC MATRIX TESTS
// ============================================================================

test('C. Live RBAC matrix: Kasir Swalayan, Admin Gudang, dan Admin Sistem', async () => {
  const adminToken = signRoleToken(1, 'admin_sistem', 1);
  const kasirToken = signRoleToken(2, 'kasir_swalayan', 2);
  const gudangToken = signRoleToken(7, 'admin_gudang', 7);

  // Kasir Swalayan denied on restricted endpoints
  for (const [m, p, body] of [
    ['GET', '/api/barang/mutasi', undefined],
    ['POST', '/api/barang/mutasi', { id_barang: 2, tujuan: 'Swalayan', jumlah: 1 }],
    ['GET', '/api/laporan/harian', undefined],
    ['GET', '/api/laporan/bulanan?bulan=7&tahun=2026', undefined],
    ['GET', '/api/laporan/tahunan?tahun=2026', undefined],
    ['POST', '/api/laporan/shu', { tahun: 2026 }],
    ['GET', '/api/laporan/riwayat-belanja-anggota', undefined],
    ['POST', '/api/supplier', { nama_supplier: 'X', telepon: '1', alamat: 'Y' }],
    ['GET', '/api/hutang', undefined],
    ['POST', '/api/auth/reset-password', { username: 'admin_sistem', new_password: 'hackedpassword' }],
  ]) {
    const r = await api(m, p, { token: kasirToken, body });
    assert.equal(r.status, 403, `Kasir ${m} ${p} expected 403, got ${r.status}`);
  }

  // Admin Gudang allowed on barang & mutasi, denied on accounting/supplier write/hutang
  assert.equal((await api('GET', '/api/barang', { token: gudangToken })).status, 200);
  assert.equal((await api('GET', '/api/barang/mutasi', { token: gudangToken })).status, 200);
  assert.equal((await api('GET', '/api/laporan/harian', { token: gudangToken })).status, 403);
  assert.equal((await api('POST', '/api/laporan/shu', { token: gudangToken, body: { tahun: 2026 } })).status, 403);
  assert.equal((await api('POST', '/api/supplier', { token: gudangToken, body: { nama_supplier: 'X' } })).status, 403);
  assert.equal((await api('GET', '/api/hutang', { token: gudangToken })).status, 403);

  // Admin Sistem allowed across all main read endpoints
  for (const [m, p, body] of [
    ['GET', '/api/dashboard', undefined],
    ['GET', '/api/barang', undefined],
    ['GET', '/api/barang/mutasi', undefined],
    ['GET', '/api/laporan/harian', undefined],
    ['GET', '/api/laporan/rekonsiliasi-kas', undefined],
    ['POST', '/api/laporan/shu', { tahun: 2026, total_shu: 10000000 }],
    ['GET', '/api/supplier', undefined],
    ['GET', '/api/hutang', undefined],
    ['GET', '/api/anggota', undefined],
    ['GET', '/api/users', undefined],
  ]) {
    const r = await api(m, p, { token: adminToken, body });
    assert.equal(r.status, 200, `Admin ${m} ${p} expected 200, got ${r.status}: ${r.text}`);
  }
});

// ============================================================================
// D. LIVE CRUD LIFECYCLE & NEGATIVE BOUNDARIES (WITH CLEANUP)
// ============================================================================

test('D. Live CRUD lifecycle /api/supplier & validasi negatif mutasi/SHU/malformed JSON', async () => {
  const adminToken = signRoleToken(1, 'admin_sistem', 1);
  let createdId = null;

  try {
    const createRes = await api('POST', '/api/supplier', {
      token: adminToken,
      body: { nama_supplier: 'QA Integration Temp Supplier', kontak: '081299990000', alamat: 'Batujajar QA' },
    });
    assert.equal(createRes.status, 201);
    createdId = createRes.json.id ?? createRes.json.id_supplier;
    assert.ok(createdId);

    const getRes = await api('GET', `/api/supplier/${createdId}`, { token: adminToken });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json.nama_supplier, 'QA Integration Temp Supplier');

    const putRes = await api('PUT', `/api/supplier/${createdId}`, {
      token: adminToken,
      body: { nama_supplier: 'QA Updated Supplier', kontak: '081200001111', alamat: 'Updated' },
    });
    assert.equal(putRes.status, 200);

    const delRes = await api('DELETE', `/api/supplier/${createdId}`, { token: adminToken });
    assert.equal(delRes.status, 200);
  } finally {
    if (createdId) {
      await dbConn.query('DELETE FROM supplier WHERE id_supplier = ?', [createdId]);
    }
  }

  // Negative boundaries: mutasi qty <= 0, invalid tujuan, SHU % != 100, malformed JSON
  assert.equal(
    (await api('POST', '/api/barang/mutasi', { token: adminToken, body: { id_barang: 2, tujuan: 'Swalayan', jumlah: 0 } })).status,
    400
  );
  assert.equal(
    (await api('POST', '/api/barang/mutasi', { token: adminToken, body: { id_barang: 2, tujuan: 'GudangIlegal', jumlah: 1 } })).status,
    400
  );
  assert.equal(
    (
      await api('POST', '/api/laporan/shu', {
        token: adminToken,
        body: { tahun: 2026, total_shu: 1000000, porsi_simpanan: 50, porsi_belanja: 50, porsi_rata: 10 },
      })
    ).status,
    400
  );

  const malformed = await api('POST', '/api/transaksi', {
    token: adminToken,
    rawBody: '{"jenis_transaksi": "Swalayan", broken_json',
  });
  assert.equal(malformed.status, 400);
  assert.equal((await api('GET', '/')).status, 200);
});

// ============================================================================
// E. DEFENSIVE SECURITY AUDIT PROBES (RECORDING REAL GAPS WITHOUT BREAKING SUITE)
// ============================================================================

test('E. Defensive Security Audit Probes: XSS storage, CORS reflection, verifyAdmin, role gaps, security headers', async () => {
  const adminToken = signRoleToken(1, 'admin_sistem', 1);
  const orderToken = signRoleToken(5, 'admin_order', 5);
  const kasirToken = signRoleToken(2, 'kasir_swalayan', 2);

  // Probe 1: Stored XSS input filtering on /api/supplier (cleanup immediately)
  let xssSupplierId = null;
  try {
    const xssPayload = "<script>alert('qa_xss')</script>";
    const rXss = await api('POST', '/api/supplier', {
      token: adminToken,
      body: { nama_supplier: xssPayload, kontak: '081', alamat: 'XSS Probe' },
    });
    if (rXss.status === 201) {
      xssSupplierId = rXss.json.id ?? rXss.json.id_supplier;
      const fetched = await api('GET', `/api/supplier/${xssSupplierId}`, { token: adminToken });
      if (fetched.json?.nama_supplier === xssPayload) {
        recordFinding('Input Filtering (XSS)', 'MEDIUM', 'POST /api/supplier menyimpan tag <script> mentah tanpa sanitasi/penolakan di backend (aman di UI Vue selama tanpa v-html).');
      }
    }
  } finally {
    if (xssSupplierId) {
      await dbConn.query('DELETE FROM supplier WHERE id_supplier = ?', [xssSupplierId]);
    }
  }

  // Probe 2: Permissive CORS reflection with credentials
  const rCors = await api('GET', '/api/dashboard', {
    token: adminToken,
    headers: { Origin: 'https://untrusted-attacker.example' },
  });
  const acao = rCors.headers.get('access-control-allow-origin');
  const acac = rCors.headers.get('access-control-allow-credentials');
  if (acao === 'https://untrusted-attacker.example' && acac === 'true') {
    recordFinding('CORS Policy', 'HIGH', 'Server merefleksikan Origin arbitrer (https://untrusted-attacker.example) bersama Access-Control-Allow-Credentials: true.');
  }

  // Probe 3: verifyAdmin privilege escalation via Admin Order (id_role = 5)
  const rOrderUsers = await api('GET', '/api/users', { token: orderToken });
  const rOrderVoucher = await api('GET', '/api/voucher/pengaturan', { token: orderToken });
  if (rOrderUsers.status === 200 || rOrderVoucher.status === 200) {
    recordFinding(
      'RBAC Backend (verifyAdmin)',
      'HIGH',
      `Role Admin Order lolos verifyAdmin: GET /api/users -> HTTP ${rOrderUsers.status}, GET /api/voucher/pengaturan -> HTTP ${rOrderVoucher.status} (karena includes("admin")).`
    );
  }

  // Probe 4: Missing role guards on GET /api/pembelian and GET /api/anggota/rekap-voucher for Kasir
  const rKasirPO = await api('GET', '/api/pembelian', { token: kasirToken });
  const rKasirVoucher = await api('GET', '/api/anggota/rekap-voucher', { token: kasirToken });
  if (rKasirPO.status === 200 || rKasirVoucher.status === 200) {
    recordFinding(
      'RBAC Endpoint Guard',
      'MEDIUM',
      `Kasir masih dapat mengakses endpoint non-kasir: GET /api/pembelian -> HTTP ${rKasirPO.status}, GET /api/anggota/rekap-voucher -> HTTP ${rKasirVoucher.status}.`
    );
  }

  // Probe 5: HTTP Security Headers
  const rRoot = await api('GET', '/');
  const missingHeaders = ['x-content-type-options', 'x-frame-options', 'content-security-policy'].filter(
    (h) => !rRoot.headers.get(h)
  );
  if (missingHeaders.length > 0) {
    recordFinding('HTTP Security Headers', 'LOW', `Header keamanan belum terpasang (mis. via helmet): ${missingHeaders.join(', ')}.`);
  }

  // Probe 6: Issue #30 & #32 live verification (DEF-02 Kasir Swalayan barang list + negative DB boundaries)
  const rSwalayan = await api('GET', '/api/barang?tipe=swalayan', { token: kasirToken });
  assert.equal(rSwalayan.status, 200);
  assert.ok(Array.isArray(rSwalayan.json?.data) && rSwalayan.json.data.length > 0, 'DEF-02: Kasir Swalayan wajib mengembalikan produk aktif');

  const rNegPO = await api('POST', '/api/pembelian', {
    token: adminToken,
    body: {
      kategori: 'Swalayan',
      id_supplier: 1,
      metode_pembayaran: 'Kontrabon',
      jatuh_tempo: '2014-03-14',
      items: [{ id_barang: 1, jumlah: -1000, harga_satuan: -125000 }],
    },
  });
  assert.equal(rNegPO.status, 400, 'Issue #32: PO qty/harga negatif & jatuh tempo lampau wajib ditolak 400');

  assert.equal(rRoot.status, 200);
  assert.equal(
    securityFindings.length,
    0,
    `Masih ditemukan celah keamanan: ${securityFindings.map((f) => `${f.category}: ${f.detail}`).join('; ')}`
  );
});
