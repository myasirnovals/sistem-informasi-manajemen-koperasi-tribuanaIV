const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const db = require('../src/config/db');
const laporanController = require('../src/controllers/laporan.controller');
const laporanRoutes = require('../src/routes/laporan.routes');
const { migrateLaporanMargin } = require('../migrations/migration_laporan_margin');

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

test('BDD getLaporanBulanan: filter bulan & tahun mengembalikan tren harian 1-31 dan rekap margin laba', async () => {
  await withStubbedExecute(
    async (sql, params) => {
      if (sql.includes('FROM transaksi')) {
        assert.deepEqual(params, ['2026-08-01', '2026-08-31']);
        return [[
          {
            tanggal: '2026-08-01',
            total_omzet: '250000.00',
            total_keuntungan: '50000.00',
            total_cash: '200000.00',
            total_kredit: '50000.00',
            total_swalayan: '150000.00',
            total_grosir: '100000.00',
            jumlah_transaksi: 3
          },
          {
            tanggal: '2026-08-15',
            total_omzet: '750000.00',
            total_keuntungan: '150000.00',
            total_cash: '750000.00',
            total_kredit: '0.00',
            total_swalayan: '250000.00',
            total_grosir: '500000.00',
            jumlah_transaksi: 5
          }
        ]];
      }
      if (sql.includes('FROM pembelian')) {
        assert.deepEqual(params, ['2026-08-01', '2026-08-31']);
        return [[
          {
            tanggal: '2026-08-02',
            total_pengeluaran: '400000.00',
            total_beli_cash: '400000.00',
            total_beli_kredit: '0.00'
          }
        ]];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      const req = { query: { bulan: '8', tahun: '2026' } };
      const res = createMockRes();
      await laporanController.getLaporanBulanan(req, res);

      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.body.periode, {
        bulan: 8,
        tahun: 2026,
        nama_bulan: 'Agustus',
        startDate: '2026-08-01',
        endDate: '2026-08-31'
      });

      // Tren harian lengkap tanggal 1 s/d 31
      assert.equal(res.body.tren_harian.length, 31);
      assert.equal(res.body.tren_harian[0].hari, 1);
      assert.equal(res.body.tren_harian[0].tanggal, '2026-08-01');
      assert.equal(res.body.tren_harian[0].total_omzet, 250000);
      assert.equal(res.body.tren_harian[0].margin_laba, 50000);
      assert.equal(res.body.tren_harian[0].persentase_margin, 20);

      // Hari tanpa transaksi tetap terisi 0
      assert.equal(res.body.tren_harian[1].hari, 2);
      assert.equal(res.body.tren_harian[1].total_omzet, 0);
      assert.equal(res.body.tren_harian[1].total_pengeluaran, 400000);

      assert.equal(res.body.tren_harian[30].hari, 31);

      // Rekapitulasi total margin laba & unit pertokoan
      assert.equal(res.body.ringkasan.total_omzet, 1000000);
      assert.equal(res.body.ringkasan.total_keuntungan, 200000);
      assert.equal(res.body.ringkasan.total_margin_laba, 200000);
      assert.equal(res.body.ringkasan.persentase_margin, 20);
      assert.equal(res.body.ringkasan.total_swalayan, 400000);
      assert.equal(res.body.ringkasan.total_grosir, 600000);
      assert.equal(res.body.ringkasan.total_pengeluaran, 400000);
      assert.equal(res.body.ringkasan.laba_bersih_arus_kas, 600000);
      assert.equal(res.body.ringkasan.total_transaksi, 8);

      // Backward compatibility
      assert.equal(res.body.penjualan.length, 2);
      assert.equal(res.body.pembelian.length, 1);
    }
  );
});

test('getLaporanBulanan: menangani bulan kabisat dan filter startDate/endDate serta validasi 400', async () => {
  await withStubbedExecute(
    async () => [[]],
    async () => {
      // Tahun kabisat Februari 2024 = 29 hari
      const resLeap = createMockRes();
      await laporanController.getLaporanBulanan({ query: { bulan: '2', tahun: '2024' } }, resLeap);
      assert.equal(resLeap.statusCode, 200);
      assert.equal(resLeap.body.tren_harian.length, 29);

      // Backward compatible startDate & endDate
      const resRange = createMockRes();
      await laporanController.getLaporanBulanan(
        { query: { startDate: '2026-07-01', endDate: '2026-07-10' } },
        resRange
      );
      assert.equal(resRange.statusCode, 200);
      assert.equal(resRange.body.tren_harian.length, 10);

      // Parameter bulan tidak valid -> 400
      const resBadMonth = createMockRes();
      await laporanController.getLaporanBulanan({ query: { bulan: '13', tahun: '2026' } }, resBadMonth);
      assert.equal(resBadMonth.statusCode, 400);

      // Rentang terbalik -> 400
      const resBadRange = createMockRes();
      await laporanController.getLaporanBulanan(
        { query: { startDate: '2026-08-10', endDate: '2026-08-01' } },
        resBadRange
      );
      assert.equal(resBadRange.statusCode, 400);
    }
  );
});

test('getLaporanTahunan: filter tahun mengembalikan 12 bulan tren_bulanan dan ringkasan margin laba', async () => {
  await withStubbedExecute(
    async (sql, params) => {
      if (sql.includes('FROM transaksi')) {
        assert.deepEqual(params, ['2026-01-01', '2026-12-31']);
        return [[
          {
            bulan: '2026-01',
            total_omzet: '1200000.00',
            total_keuntungan: '300000.00',
            total_cash: '1000000.00',
            total_kredit: '200000.00',
            total_swalayan: '700000.00',
            total_grosir: '500000.00',
            jumlah_transaksi: 12
          },
          {
            bulan: '2026-08',
            total_omzet: '2000000.00',
            total_keuntungan: '500000.00',
            total_cash: '1500000.00',
            total_kredit: '500000.00',
            total_swalayan: '1200000.00',
            total_grosir: '800000.00',
            jumlah_transaksi: 20
          }
        ]];
      }
      if (sql.includes('FROM pembelian')) {
        assert.deepEqual(params, ['2026-01-01', '2026-12-31']);
        return [[
          {
            bulan: '2026-08',
            total_pengeluaran: '900000.00',
            total_beli_cash: '600000.00',
            total_beli_kredit: '300000.00'
          }
        ]];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      const req = { query: { tahun: '2026' } };
      const res = createMockRes();
      await laporanController.getLaporanTahunan(req, res);

      assert.equal(res.statusCode, 200);
      assert.deepEqual(res.body.periode, {
        tahun: 2026,
        startDate: '2026-01-01',
        endDate: '2026-12-31'
      });
      assert.equal(res.body.tren_bulanan.length, 12);
      assert.equal(res.body.tren_bulanan[0].nama_bulan, 'Januari');
      assert.equal(res.body.tren_bulanan[0].total_omzet, 1200000);
      assert.equal(res.body.tren_bulanan[7].nama_bulan, 'Agustus');
      assert.equal(res.body.tren_bulanan[7].total_margin_laba, undefined);
      assert.equal(res.body.tren_bulanan[7].margin_laba, 500000);
      assert.equal(res.body.tren_bulanan[11].nama_bulan, 'Desember');

      assert.equal(res.body.ringkasan.total_omzet, 3200000);
      assert.equal(res.body.ringkasan.total_margin_laba, 800000);
      assert.equal(res.body.ringkasan.persentase_margin, 25);
      assert.equal(res.body.ringkasan.total_pengeluaran, 900000);
      assert.equal(res.body.ringkasan.total_swalayan, 1900000);
      assert.equal(res.body.ringkasan.total_grosir, 1300000);
    }
  );
});

test('laporan.routes: memblokir request tanpa token (401) dan role kasir (403), mengizinkan Admin Sistem', async () => {
  const middlewareLayers = laporanRoutes.stack.filter((layer) => !layer.route);
  assert.equal(middlewareLayers.length >= 2, true);

  const [verifyTokenMw, authorizeRoleMw] = middlewareLayers.map((l) => l.handle);

  // 1. Tanpa token -> 401
  const resNoToken = createMockRes();
  let nextCalled = false;
  verifyTokenMw({ headers: {}, cookies: {} }, resNoToken, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(resNoToken.statusCode, 401);

  // 2. Role Kasir Swalayan -> 403
  await withStubbedExecute(
    async () => [[{ nama_role: 'Kasir Swalayan' }]],
    async () => {
      const resKasir = createMockRes();
      let roleNext = false;
      await authorizeRoleMw({ user: { id_role: 2 } }, resKasir, () => {
        roleNext = true;
      });
      assert.equal(roleNext, false);
      assert.equal(resKasir.statusCode, 403);
    }
  );

  // 3. Token valid + Role Admin Sistem -> lanjut next()
  const token = jwt.sign(
    { id_pengguna: 1, id_role: 1, username: 'admin_sistem' },
    process.env.JWT_SECRET || 'supersecretjwtkey_koperasi'
  );
  const reqValid = { headers: { authorization: `Bearer ${token}` }, cookies: {} };
  const resValid = createMockRes();
  let tokenOk = false;
  verifyTokenMw(reqValid, resValid, () => {
    tokenOk = true;
  });
  assert.equal(tokenOk, true);

  await withStubbedExecute(
    async () => [[{ nama_role: 'Admin Sistem' }]],
    async () => {
      let roleOk = false;
      await authorizeRoleMw(reqValid, resValid, () => {
        roleOk = true;
      });
      assert.equal(roleOk, true);
    }
  );
});

test('migration_laporan_margin: menambahkan total_keuntungan & snapshot_harga_beli secara idempoten', async () => {
  const executed = [];
  const mockConn = {
    async query(sql) {
      executed.push(sql);
      if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
        return [[]];
      }
      return [[]];
    }
  };

  await migrateLaporanMargin(mockConn);
  assert.equal(executed.some((sql) => sql.includes('ADD COLUMN total_keuntungan')), true);
  assert.equal(executed.some((sql) => sql.includes('ADD COLUMN snapshot_harga_beli')), true);
  assert.equal(executed.some((sql) => sql.includes('UPDATE transaksi t')), true);
});
