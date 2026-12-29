const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const bcrypt = require('bcrypt');

const db = require('../src/config/db');
const serverlessApp = require('../../api/index.js');

test('scripts/vercel-smoke-test.mjs [US-23]: lulus end-to-end (health, SPA rewrite, CORS, 401, login cookie, logout) pada server simulasi Vercel', async () => {
  const smokeModuleUrl = pathToFileURL(path.resolve(__dirname, '../../scripts/vercel-smoke-test.mjs')).href;
  const { runSmokeSuite } = await import(smokeModuleUrl);

  const origQuery = db.query;
  const origExecute = db.execute;
  const passwordHash = await bcrypt.hash('rahasia123', 10);

  // Simulasikan behavior vercel.json: /api/* -> serverless Express, lainnya -> SPA index.html
  const server = http.createServer((req, res) => {
    if (req.url === '/api' || req.url.startsWith('/api/')) {
      return serverlessApp(req, res);
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><head><title>Koperasi Tribuana IV</title></head><body><div id="app"></div></body></html>');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    db.query = async (sql) => {
      if (String(sql).includes('SELECT 1')) return [[{ ok: 1 }]];
      return [[]];
    };
    db.execute = async (sql) => {
      const q = String(sql).toLowerCase();
      if (q.includes('from pengguna') && q.includes('where p.username = ?')) {
        return [[{
          id_pengguna: 1,
          username: 'admin_sistem',
          password: passwordHash,
          nama_pengguna: 'Admin Sistem Utama',
          id_role: 1,
          nama_role: 'Admin Sistem',
          pin: null,
        }]];
      }
      if (q.includes('from role')) {
        return [[{ id_role: 1, nama_role: 'Admin Sistem' }]];
      }
      if (q.includes('count(*)')) {
        return [[{ total: 0 }]];
      }
      return [[]];
    };

    const summary = await runSmokeSuite({
      baseUrl,
      username: 'admin_sistem',
      password: 'rahasia123',
    });

    assert.equal(summary.allPassed, true, `Expected all smoke checks to pass: ${JSON.stringify(summary.results)}`);
    assert.equal(summary.passedCount, 7);
    assert.equal(summary.totalCount, 7);

    // Negative proof: jika DB disconnected -> VRC-01 wajib FAIL
    db.query = async () => { throw new Error('ECONNREFUSED'); };
    const failedSummary = await runSmokeSuite({ baseUrl });
    assert.equal(failedSummary.allPassed, false);
    const vrc01 = failedSummary.results.find((r) => r.id === 'VRC-01');
    assert.equal(vrc01.passed, false);
  } finally {
    db.query = origQuery;
    db.execute = origExecute;
    await new Promise((resolve) => server.close(resolve));
  }
});
