const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const laporanController = require('../src/controllers/laporan.controller');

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

test('BDD getLaporanSHU: membagi alokasi SHU secara proporsional berdasarkan simpanan, belanja, dan bagi rata', async () => {
  await withStubbedExecute(
    async (sql, params) => {
      if (sql.includes('FROM anggota')) {
        return [[
          { nrp: '111111', nama: 'Serka Budi', pangkat: 'Serka', jenis_anggota: 'Militer', simpanan: '3000000.00' },
          { nrp: '222222', nama: 'Prada Andi', pangkat: 'Prada', jenis_anggota: 'Militer', simpanan: '1000000.00' }
        ]];
      }
      if (sql.includes('FROM transaksi')) {
        assert.deepEqual(params, ['2026-01-01', '2026-12-31']);
        return [[
          {
            nrp: '111111',
            total_belanja: '6000000.00',
            belanja_swalayan: '4000000.00',
            belanja_grosir: '2000000.00',
            total_voucher_terpakai: '200000.00',
            jumlah_transaksi: 10,
            transaksi_terakhir: '2026-08-20'
          },
          {
            nrp: '222222',
            total_belanja: '4000000.00',
            belanja_swalayan: '4000000.00',
            belanja_grosir: '0.00',
            total_voucher_terpakai: '100000.00',
            jumlah_transaksi: 8,
            transaksi_terakhir: '2026-08-19'
          }
        ]];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      const req = {
        body: {
          total_shu: 10000000,
          porsi_simpanan: 50,  // pool 5.000.000
          porsi_belanja: 30,   // pool 3.000.000
          porsi_bagi_rata: 20, // pool 2.000.000 -> 1.000.000 per orang
          tahun: 2026
        }
      };
      const res = createMockRes();
      await laporanController.getLaporanSHU(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(Array.isArray(res.body), true);
      assert.equal(res.body.length, 2);

      const budi = res.body.find((r) => r.nrp === '111111');
      const andi = res.body.find((r) => r.nrp === '222222');

      // Budi: 3/4 * 5jt = 3.750.000 (simpanan) + 6/10 * 3jt = 1.800.000 (belanja) + 1.000.000 = 6.550.000
      assert.equal(budi.shu_simpanan, 3750000);
      assert.equal(budi.shu_belanja, 1800000);
      assert.equal(budi.shu_bagirata, 1000000);
      assert.equal(budi.total_diterima, 6550000);

      // Andi: 1/4 * 5jt = 1.250.000 (simpanan) + 4/10 * 3jt = 1.200.000 (belanja) + 1.000.000 = 3.450.000
      assert.equal(andi.shu_simpanan, 1250000);
      assert.equal(andi.shu_belanja, 1200000);
      assert.equal(andi.shu_bagirata, 1000000);
      assert.equal(andi.total_diterima, 3450000);

      // Total distribusi seluruh anggota tepat 10.000.000
      assert.equal(budi.total_diterima + andi.total_diterima, 10000000);
    }
  );
});

test('getLaporanSHU: aman ketika simpanan 0, mendukung include_voucher=false, dan memvalidasi total porsi 100%', async () => {
  await withStubbedExecute(
    async (sql) => {
      if (sql.includes('FROM anggota')) {
        return [[{ nrp: '111111', nama: 'Serka Budi', pangkat: 'Serka', jenis_anggota: 'Militer', simpanan: '0.00' }]];
      }
      if (sql.includes('FROM transaksi')) {
        assert.equal(sql.includes('GREATEST(0, total_bayar - COALESCE(dibayar_voucher, 0))'), true);
        return [[{ nrp: '111111', total_belanja: '500000.00', belanja_swalayan: '500000.00', belanja_grosir: '0.00', total_voucher_terpakai: '100000.00', jumlah_transaksi: 2 }]];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      const resZero = createMockRes();
      await laporanController.getLaporanSHU(
        { body: { total_shu: 1000000, porsi_simpanan: 50, porsi_belanja: 25, porsi_bagi_rata: 25, include_voucher: false } },
        resZero
      );
      assert.equal(resZero.statusCode, 200);
      assert.equal(resZero.body[0].shu_simpanan, 0);
      assert.equal(resZero.body[0].shu_belanja, 250000);
      assert.equal(resZero.body[0].shu_bagirata, 250000);

      // Total porsi != 100% -> 400
      const resBadPct = createMockRes();
      await laporanController.getLaporanSHU(
        { body: { total_shu: 1000000, porsi_simpanan: 50, porsi_belanja: 30, porsi_bagi_rata: 30 } },
        resBadPct
      );
      assert.equal(resBadPct.statusCode, 400);
    }
  );
});

test('getRiwayatBelanjaAnggota: mengembalikan rekap belanja NRP, detail transaksi per NRP, dan 404 jika NRP tidak ada', async () => {
  await withStubbedExecute(
    async (sql, params) => {
      if (sql.includes('FROM anggota')) {
        if (params.includes('999999')) return [[]];
        return [[{ nrp: '197910052005012009', nama: 'Linda Lucyana', pangkat: 'III/C', jenis_anggota: 'PNS', simpanan: '925000.00' }]];
      }
      if (sql.includes('GROUP BY nrp')) {
        return [[{
          nrp: '197910052005012009',
          total_belanja: '10938100.00',
          belanja_swalayan: '8000000.00',
          belanja_grosir: '2938100.00',
          total_voucher_terpakai: '600000.00',
          jumlah_transaksi: 24,
          transaksi_terakhir: '2026-08-25'
        }]];
      }
      if (sql.includes('SELECT id_transaksi, waktu_transaksi')) {
        return [[
          { id_transaksi: 10, waktu_transaksi: '2026-08-25 10:00:00', jenis_transaksi: 'Swalayan', metode_pembayaran: 'Cash', total_bayar: '250000.00', dibayar_voucher: '100000.00' }
        ]];
      }
      throw new Error('Unexpected SQL: ' + sql);
    },
    async () => {
      // 1. Detail per NRP + filter tahun
      const resDetail = createMockRes();
      await laporanController.getRiwayatBelanjaAnggota(
        { query: { nrp: '197910052005012009', tahun: '2026' } },
        resDetail
      );
      assert.equal(resDetail.statusCode, 200);
      assert.equal(resDetail.body.ringkasan.total_anggota_aktif, 1);
      assert.equal(resDetail.body.ringkasan.total_simpanan_anggota, 925000);
      assert.equal(resDetail.body.ringkasan.total_belanja_anggota, 10938100);
      assert.equal(resDetail.body.data[0].belanja_swalayan, 8000000);
      assert.equal(resDetail.body.data[0].belanja_grosir, 2938100);
      assert.equal(resDetail.body.detail_transaksi.length, 1);

      // 2. NRP tidak ditemukan -> 404
      const res404 = createMockRes();
      await laporanController.getRiwayatBelanjaAnggota({ query: { nrp: '999999' } }, res404);
      assert.equal(res404.statusCode, 404);
    }
  );
});
