const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');

const BACKEND_DIR = path.resolve(__dirname, '../..');
require(path.join(BACKEND_DIR, 'node_modules/dotenv')).config({ path: path.join(BACKEND_DIR, '.env') });

const jwt = require(path.join(BACKEND_DIR, 'node_modules/jsonwebtoken'));
const mysql = require(path.join(BACKEND_DIR, 'node_modules/mysql2/promise'));

const PORT = Number(process.env.FACTUAL_TEST_PORT || 3019);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const SECRET = process.env.JWT_SECRET || 'supersecretjwtkey_koperasi';

const DOMESTIC_PHONE_REGEX = /^0[0-9]{9,12}$/; // 10 s.d. 13 digit termasuk angka 0 di depan

let srv = null;
let srvLogs = '';
let dbConn = null;

async function waitForServer(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE_URL}/`);
      if (r.ok) return;
    } catch (_) {}
    await new Promise((res) => setTimeout(res, 250));
  }
  throw new Error(`Express server gagal start di ${BASE_URL}:\n${srvLogs.slice(-1000)}`);
}

async function api(method, urlPath, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}
  return { status: res.status, json, text };
}

function adminJwt() {
  return jwt.sign({ id_pengguna: 1, username: 'admin_sistem', id_role: 1 }, SECRET, { expiresIn: '1h' });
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
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stdout.on('data', (d) => { srvLogs += d.toString(); });
  srv.stderr.on('data', (d) => { srvLogs += d.toString(); });
  await waitForServer();
});

test.after(async () => {
  if (srv && !srv.killed) {
    srv.kill('SIGTERM');
    await new Promise((res) => setTimeout(res, 400));
    if (!srv.killed) srv.kill('SIGKILL');
  }
  if (dbConn) await dbConn.end();
});

// ============================================================================
// 1. AUDIT DATA EKSISTING DI DATABASE MYSQL (CEK ANOMALI DATA NYATA)
// ============================================================================
test('Factual DB Audit: seluruh data eksisting supplier, anggota, barang, dan pembelian harus faktual', async () => {
  const anomalies = [];

  const [suppliers] = await dbConn.query(
    'SELECT id_supplier, nama_supplier, kontak, alamat FROM supplier WHERE is_active = 1'
  );
  for (const s of suppliers) {
    if (s.kontak !== null && String(s.kontak).trim() !== '') {
      const cleanDigits = String(s.kontak).replace(/[\s\-()]/g, '');
      if (!DOMESTIC_PHONE_REGEX.test(cleanDigits)) {
        anomalies.push(
          `[Supplier #${s.id_supplier} "${s.nama_supplier}"] kontak non-faktual "${s.kontak}" (${String(s.kontak).length} char; wajib 0 + total 10-13 digit)`
        );
      }
    }
    if (s.alamat && /\bfunction\b|\breturn\b|[<>]/i.test(s.alamat)) {
      anomalies.push(`[Supplier #${s.id_supplier} "${s.nama_supplier}"] alamat berisi potongan kode/HTML: ${JSON.stringify(s.alamat)}`);
    }
  }

  const [anggota] = await dbConn.query(
    'SELECT nrp, nama, jenis_anggota, simpanan, saldo_voucher FROM anggota'
  );
  for (const a of anggota) {
    if (Number(a.saldo_voucher) < 0 || Number(a.simpanan) < 0) {
      anomalies.push(
        `[Anggota NRP=${a.nrp} "${a.nama}"] nilai keuangan negatif (simpanan=${a.simpanan}, saldo_voucher=${a.saldo_voucher})`
      );
    }
    if (a.jenis_anggota && !['Militer', 'PNS', 'PPPK'].includes(a.jenis_anggota)) {
      anomalies.push(`[Anggota NRP=${a.nrp}] jenis_anggota tidak resmi: "${a.jenis_anggota}"`);
    }
  }

  const [barang] = await dbConn.query(
    'SELECT id_barang, nama_barang, harga_beli, harga_swalayan, harga_grosir, stok_gudang, stok_swalayan, stok_grosir, min_beli, isi_koli FROM barang WHERE is_active = 1'
  );
  for (const b of barang) {
    if (
      Number(b.harga_beli) < 0 ||
      Number(b.harga_swalayan) < 0 ||
      Number(b.harga_grosir) < 0 ||
      Number(b.stok_gudang) < 0 ||
      Number(b.stok_swalayan) < 0 ||
      Number(b.stok_grosir) < 0 ||
      Number(b.min_beli) < 1 ||
      Number(b.isi_koli) < 1
    ) {
      anomalies.push(`[Barang #${b.id_barang} "${b.nama_barang}"] angka stok/harga/min_beli tidak faktual`);
    }
    if (Number(b.harga_swalayan) > 0 && Number(b.harga_beli) > Number(b.harga_swalayan)) {
      anomalies.push(
        `[Barang #${b.id_barang} "${b.nama_barang}"] harga_beli (${b.harga_beli}) > harga_swalayan (${b.harga_swalayan}) (indikasi anomali input)`
      );
    }
  }

  const [pembelian] = await dbConn.query(
    'SELECT id_pembelian, total_biaya, jatuh_tempo FROM pembelian'
  );
  for (const p of pembelian) {
    if (Number(p.total_biaya) < 0 || Number(p.total_biaya) >= 50000000) {
      anomalies.push(`[Pembelian #PO-${p.id_pembelian}] total_biaya anomali (${p.total_biaya})`);
    }
    if (p.jatuh_tempo && new Date(p.jatuh_tempo) < new Date('2020-01-01')) {
      anomalies.push(`[Pembelian #PO-${p.id_pembelian}] jatuh_tempo lampau (${p.jatuh_tempo.toISOString().slice(0, 10)})`);
    }
  }

  if (anomalies.length > 0) {
    console.log('\n=== [FACTUAL DB AUDIT] DITEMUKAN DATA NON-FAKTUAL DI DATABASE ===');
    for (const msg of anomalies) console.log(`- ${msg}`);
  }

  assert.equal(anomalies.length, 0, `Ditemukan ${anomalies.length} data tidak faktual di DB:\n${anomalies.join('\n')}`);
});

// ============================================================================
// 2. AUDIT LIVE API INPUT SUPPLIER & BARANG (TOLAK INPUT TIDAK FAKTUAL)
// ============================================================================
test('Factual Live API Audit: POST /api/supplier wajib menegakkan telepon domestik 10-13 digit diawali 0 & bersih DB', async () => {
  const token = adminJwt();
  const createdIds = [];

  try {
    // Valid 12 digit diawali 0 -> harus 201
    const okRes = await api('POST', '/api/supplier', {
      token,
      body: { nama_supplier: 'PT QA Faktual Valid', kontak: '081234567890', alamat: 'Jl. Koperasi No. 10' },
    });
    assert.equal(okRes.status, 201);
    if (okRes.json?.id) createdIds.push(okRes.json.id);

    // Non-faktual -> harus 400
    for (const [phone, reason] of [
      ['0812345', '7 digit'],
      ['08123456789012', '14 digit'],
      ['81234567890', 'tanpa 0 di depan'],
    ]) {
      const badRes = await api('POST', '/api/supplier', {
        token,
        body: { nama_supplier: 'PT QA Telepon Aneh', kontak: phone, alamat: 'Bandung' },
      });
      if (badRes.json?.id) createdIds.push(badRes.json.id);
      assert.equal(
        badRes.status,
        400,
        `API /api/supplier meloloskan kontak tidak faktual "${phone}" (${reason}) dengan HTTP ${badRes.status}`
      );
    }
  } finally {
    for (const id of createdIds) {
      await dbConn.query('DELETE FROM supplier WHERE id_supplier = ?', [id]);
    }
  }
});

test('Factual Live API Audit: POST /api/barang wajib menolak harga/stok negatif & min_beli <= 0', async () => {
  const token = adminJwt();
  const createdIds = [];

  try {
    const badRes = await api('POST', '/api/barang', {
      token,
      body: {
        nama_barang: 'QA Barang Negatif API',
        golongan: 'FOOD',
        barcode: `QAF-${Date.now()}`,
        harga_beli: -5000,
        harga_swalayan: -1000,
        stok_gudang: -5,
        min_beli: 0,
      },
    });
    if (badRes.json?.id_barang) createdIds.push(badRes.json.id_barang);
    assert.equal(
      badRes.status,
      400,
      `API /api/barang meloloskan harga/stok negatif dengan HTTP ${badRes.status}`
    );
  } finally {
    for (const id of createdIds) {
      await dbConn.query('DELETE FROM barang WHERE id_barang = ?', [id]);
    }
  }
});
