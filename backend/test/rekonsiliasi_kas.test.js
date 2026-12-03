const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const laporanController = require('../src/controllers/laporan.controller');
const laporanRoutes = require('../src/routes/laporan.routes');
const { migrateRekonsiliasiKas } = require('../migrations/migration_rekonsiliasi_kas');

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

function withStubbedExecute(executeImpl, fn) {
  const origExecute = db.execute;
  db.execute = executeImpl;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      db.execute = origExecute;
    });
}

test('BDD getRekonsiliasiKas: menampilkan total tunai bersih, total voucher, dan uang di laci untuk shift kasir', async () => {
  await withStubbedExecute(
    async (sql, params) => {
      if (sql.includes('FROM role WHERE id_role')) {
        return [[{ nama_role: 'Kasir Swalayan' }]];
      }
      if (sql.includes('FROM transaksi')) {
        // Kasir otomatis ter-scope ke id_pengguna = 2
        assert.deepEqual(params, ['2026-08-15', 2]);
        return [[
          {
            total_omzet: '550000.00',
            total_transaksi_tunai: '300000.00',
            total_tunai_bruto: '400000.00',
            total_voucher: '100000.00',
            total_non_tunai: '150000.00',
            total_swalayan: '550000.00',
            total_grosir: '0.00',
            jumlah_transaksi: 6
          }
        ]];
      }
      if (sql.includes('FROM rekonsiliasi_kas')) {
        assert.deepEqual(params, ['2026-08-15', 2]);
        return [[]];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      const req = {
        user: { id_pengguna: 2, id_role: 2 },
        query: { tanggal: '2026-08-15', modal_awal: '100000', id_kasir: '99' } // kasir tidak bisa override id_kasir
      };
      const res = createMockRes();
      await laporanController.getRekonsiliasiKas(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.id_kasir, 2);
      assert.equal(res.body.ringkasan_kas.total_omzet, 550000);
      assert.equal(res.body.ringkasan_kas.total_transaksi_tunai, 300000);
      assert.equal(res.body.ringkasan_kas.total_voucher, 100000);
      assert.equal(res.body.ringkasan_kas.total_non_tunai, 150000);
      assert.equal(res.body.ringkasan_kas.modal_awal, 100000);
      assert.equal(res.body.ringkasan_kas.uang_seharusnya_di_laci, 400000);
    }
  );
});

test('submitRekonsiliasiKas: menghitung status Sesuai/Lebih/Kurang dan memvalidasi input uang_fisik', async () => {
  const inserted = [];

  await withStubbedExecute(
    async (sql, params) => {
      if (sql.includes('FROM role WHERE id_role')) {
        return [[{ nama_role: 'Kasir Swalayan' }]];
      }
      if (sql.includes('FROM transaksi')) {
        return [[
          {
            total_omzet: '350000.00',
            total_transaksi_tunai: '250000.00',
            total_tunai_bruto: '350000.00',
            total_voucher: '100000.00',
            total_non_tunai: '0.00',
            total_swalayan: '350000.00',
            total_grosir: '0.00',
            jumlah_transaksi: 4
          }
        ]];
      }
      if (sql.includes('INSERT INTO rekonsiliasi_kas')) {
        inserted.push(params);
        return [{ insertId: inserted.length }];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      // 1. Sesuai (uang_fisik === uang_sistem)
      const resSesuai = createMockRes();
      await laporanController.submitRekonsiliasiKas(
        {
          user: { id_pengguna: 2, id_role: 2 },
          body: { tanggal: '2026-08-15', shift: 'Pagi', uang_fisik: 250000 }
        },
        resSesuai
      );
      assert.equal(resSesuai.statusCode, 201);
      assert.equal(resSesuai.body.data.status, 'Sesuai');
      assert.equal(resSesuai.body.data.selisih, 0);
      assert.equal(resSesuai.body.data.status_verifikasi, 'Menunggu Verifikasi');

      // 2. Kurang (uang_fisik < uang_sistem)
      const resKurang = createMockRes();
      await laporanController.submitRekonsiliasiKas(
        {
          user: { id_pengguna: 2, id_role: 2 },
          body: { tanggal: '2026-08-15', shift: 'Siang', uang_fisik: 245000, catatan: 'Kurang Rp 5.000' }
        },
        resKurang
      );
      assert.equal(resKurang.statusCode, 201);
      assert.equal(resKurang.body.data.status, 'Kurang');
      assert.equal(resKurang.body.data.selisih, -5000);

      // 3. Lebih (uang_fisik > uang_sistem)
      const resLebih = createMockRes();
      await laporanController.submitRekonsiliasiKas(
        {
          user: { id_pengguna: 2, id_role: 2 },
          body: { tanggal: '2026-08-15', shift: 'Malam', uang_fisik: 255000 }
        },
        resLebih
      );
      assert.equal(resLebih.statusCode, 201);
      assert.equal(resLebih.body.data.status, 'Lebih');
      assert.equal(resLebih.body.data.selisih, 5000);

      // 4. Uang fisik negatif -> 400
      const resNeg = createMockRes();
      await laporanController.submitRekonsiliasiKas(
        {
          user: { id_pengguna: 2, id_role: 2 },
          body: { tanggal: '2026-08-15', uang_fisik: -1000 }
        },
        resNeg
      );
      assert.equal(resNeg.statusCode, 400);
    }
  );
});

test('verifikasiRekonsiliasiKas: memverifikasi setoran dan menolak ID tidak ditemukan', async () => {
  await withStubbedExecute(
    async (sql) => {
      if (sql.includes('SELECT id_rekonsiliasi FROM rekonsiliasi_kas')) {
        return [[{ id_rekonsiliasi: 1 }]];
      }
      if (sql.includes('UPDATE rekonsiliasi_kas')) {
        return [{ affectedRows: 1 }];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      const res = createMockRes();
      await laporanController.verifikasiRekonsiliasiKas(
        { params: { id: '1' }, user: { id_pengguna: 1 }, body: { catatan: 'Cocok diterima bendahara' } },
        res
      );
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.status_verifikasi, 'Terverifikasi');
    }
  );

  await withStubbedExecute(
    async () => [[]],
    async () => {
      const res = createMockRes();
      await laporanController.verifikasiRekonsiliasiKas(
        { params: { id: '999' }, user: { id_pengguna: 1 }, body: {} },
        res
      );
      assert.equal(res.statusCode, 404);
    }
  );
});

test('laporan.routes rekonsiliasi: kasir boleh akses GET/POST rekonsiliasi-kas, diblokir untuk PUT verifikasi', async () => {
  const getLayer = laporanRoutes.stack.find((l) => l.route && l.route.path === '/rekonsiliasi-kas' && l.route.methods.get);
  const putLayer = laporanRoutes.stack.find((l) => l.route && l.route.path === '/rekonsiliasi-kas/:id/verifikasi' && l.route.methods.put);
  assert.ok(getLayer);
  assert.ok(putLayer);

  const kasirMw = getLayer.route.stack[0].handle;
  const verifikasiMw = putLayer.route.stack[0].handle;

  await withStubbedExecute(
    async () => [[{ nama_role: 'Kasir Swalayan' }]],
    async () => {
      let kasirAllowed = false;
      await kasirMw({ user: { id_role: 2 } }, createMockRes(), () => {
        kasirAllowed = true;
      });
      assert.equal(kasirAllowed, true);

      const resBlocked = createMockRes();
      let kasirVerifyAllowed = false;
      await verifikasiMw({ user: { id_role: 2 } }, resBlocked, () => {
        kasirVerifyAllowed = true;
      });
      assert.equal(kasirVerifyAllowed, false);
      assert.equal(resBlocked.statusCode, 403);
    }
  );
});

test('migration_rekonsiliasi_kas: membuat tabel rekonsiliasi_kas secara idempoten', async () => {
  const executed = [];
  await migrateRekonsiliasiKas({
    async query(sql) {
      executed.push(sql);
      return [[]];
    }
  });
  assert.equal(executed.some((s) => s.includes('CREATE TABLE IF NOT EXISTS rekonsiliasi_kas')), true);
});
