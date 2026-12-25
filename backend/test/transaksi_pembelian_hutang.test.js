const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const transaksiController = require('../src/controllers/transaksi.controller');
const pembelianController = require('../src/controllers/pembelian.controller');
const hutangController = require('../src/controllers/hutang.controller');
const dashboardController = require('../src/controllers/dashboard.controller');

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

function withStubbedDb({ executeImpl, getConnectionImpl }, fn) {
  const origExec = db.execute;
  const origGetConn = db.getConnection;
  if (executeImpl) db.execute = executeImpl;
  if (getConnectionImpl) db.getConnection = getConnectionImpl;
  return Promise.resolve().then(fn).finally(() => {
    db.execute = origExec;
    db.getConnection = origGetConn;
  });
}

test('transaksiController.createTransaksi [Positif]: commit atomik Swalayan + potongan voucher Rp 100.000', async () => {
  let committed = false;
  let rolledBack = false;
  const queries = [];

  const mockConn = {
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() { rolledBack = true; },
    release() {},
    async execute(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 50 }];
      if (sql.includes('SELECT * FROM barang')) {
        return [[{
          id_barang: 2,
          nama_barang: 'Beras 5kg',
          harga_beli: 60000,
          harga_swalayan: 65000,
          harga_grosir: 63000,
          stok_swalayan: 10,
          stok_grosir: 5
        }]];
      }
      if (sql.includes('SELECT * FROM anggota')) {
        return [[{ nrp: '3194040774', saldo_voucher: '200000.00' }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const res = createMockRes();
    await transaksiController.createTransaksi(
      {
        user: { id_pengguna: 2 },
        body: {
          jenis_transaksi: 'Swalayan',
          nrp: '3194040774',
          metode_pembayaran: 'Cash',
          nominal_voucher: 100000,
          items: [{ id_barang: 2, quantity: 2, diskon: 0 }] // 2 * 65.000 = 130.000
        }
      },
      res
    );

    assert.equal(res.statusCode, 201);
    assert.equal(res.body.total_bayar, 130000);
    assert.equal(committed, true);
    assert.equal(rolledBack, false);
    assert.equal(queries.some((q) => q.sql.includes('UPDATE barang SET stok_swalayan')), true);
    assert.equal(queries.some((q) => q.sql.includes('UPDATE anggota SET saldo_voucher = saldo_voucher - ?')), true);
    assert.equal(queries.some((q) => q.sql.includes('INSERT INTO jurnal_akuntansi')), true);
  });
});

test('transaksiController.createTransaksi [US-22 #28 Anti-Deadlock]: mengurutkan id_barang menaik sebelum SELECT ... FOR UPDATE', async () => {
  const lockedIds = [];
  const mockConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, params) {
      if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 60 }];
      if (sql.includes('SELECT * FROM barang WHERE id_barang = ? FOR UPDATE')) {
        lockedIds.push(params[0]);
        return [[{
          id_barang: params[0],
          nama_barang: `Item ${params[0]}`,
          harga_beli: 1000,
          harga_swalayan: 2000,
          stok_swalayan: 50
        }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const res = createMockRes();
    await transaksiController.createTransaksi(
      {
        user: { id_pengguna: 2 },
        body: {
          jenis_transaksi: 'Swalayan',
          items: [
            { id_barang: 9, quantity: 1 },
            { id_barang: 2, quantity: 1 },
            { id_barang: 5, quantity: 1 }
          ]
        }
      },
      res
    );
    assert.equal(res.statusCode, 201);
    assert.deepEqual(lockedIds, [2, 5, 9]);
  });
});

test('transaksiController.createTransaksi [Negatif & BVA]: rollback atomik jika item ke-2 kurang stok & validasi batas voucher', async () => {
  // 1. jenis_transaksi tidak valid -> 400
  let releasedBadType = false;
  await withStubbedDb(
    { getConnectionImpl: async () => ({ release() { releasedBadType = true; } }) },
    async () => {
      const resBadType = createMockRes();
      await transaksiController.createTransaksi(
        { user: { id_pengguna: 2 }, body: { jenis_transaksi: 'Online', items: [{ id_barang: 1, quantity: 1 }] } },
        resBadType
      );
      assert.equal(resBadType.statusCode, 400);
      assert.equal(releasedBadType, true);
    }
  );

  // 2. Rollback atomik saat item ke-2 melebihi stok
  let committed = false;
  let rolledBack = false;
  const mockConnRollback = {
    async beginTransaction() {},
    async commit() { committed = true; },
    async rollback() { rolledBack = true; },
    release() {},
    async execute(sql, params) {
      if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 51 }];
      if (sql.includes('SELECT * FROM barang')) {
        if (params[0] === 2) {
          return [[{ id_barang: 2, nama_barang: 'Beras', harga_beli: 60000, harga_swalayan: 65000, stok_swalayan: 10 }]];
        }
        return [[{ id_barang: 4, nama_barang: 'Gula', harga_beli: 14000, harga_swalayan: 16000, stok_swalayan: 5 }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConnRollback }, async () => {
    const resFail = createMockRes();
    await transaksiController.createTransaksi(
      {
        user: { id_pengguna: 2 },
        body: {
          jenis_transaksi: 'Swalayan',
          items: [
            { id_barang: 2, quantity: 1 },
            { id_barang: 4, quantity: 999 }
          ]
        }
      },
      resFail
    );
    assert.equal(resFail.statusCode, 400);
    assert.match(resFail.body.message, /Stok Swalayan tidak mencukupi/);
    assert.equal(committed, false);
    assert.equal(rolledBack, true);
  });

  // 3. BVA Voucher: total belanja Rp 99.000 (< Rp 100.000) -> ditolak & rollback
  let voucherRolledBack = false;
  const mockConnVoucherBva = {
    async beginTransaction() {},
    async commit() {},
    async rollback() { voucherRolledBack = true; },
    release() {},
    async execute(sql) {
      if (sql.includes('INSERT INTO transaksi')) return [{ insertId: 52 }];
      if (sql.includes('SELECT * FROM barang')) {
        return [[{ id_barang: 2, nama_barang: 'Item', harga_beli: 80000, harga_swalayan: 99000, stok_swalayan: 10 }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConnVoucherBva }, async () => {
    const resBva = createMockRes();
    await transaksiController.createTransaksi(
      {
        user: { id_pengguna: 2 },
        body: {
          jenis_transaksi: 'Swalayan',
          nrp: '3194040774',
          nominal_voucher: 100000,
          items: [{ id_barang: 2, quantity: 1 }]
        }
      },
      resBva
    );
    assert.equal(resBva.statusCode, 400);
    assert.match(resBva.body.message, /minimal pembelanjaan Rp 100\.000/);
    assert.equal(voucherRolledBack, true);
  });
});

test('pembelianController [Positif & Negatif]: validasi field wajib 400, status invalid 400, create PO valid 201', async () => {
  const mockConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('INSERT INTO pembelian')) return [{ insertId: 7 }];
      if (sql.includes('SELECT nama_barang FROM barang')) return [[{ nama_barang: 'Beras 5kg' }]];
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    // Negatif: data tidak lengkap
    const resMissing = createMockRes();
    await pembelianController.createPembelian({ user: { id_pengguna: 1 }, body: { kategori: 'Swalayan' } }, resMissing);
    assert.equal(resMissing.statusCode, 400);

    // Negatif: status tidak valid
    const resBadStatus = createMockRes();
    await pembelianController.updateStatus({ params: { id: '7' }, body: { status: 'Ngawur' } }, resBadStatus);
    assert.equal(resBadStatus.statusCode, 400);

    // Positif: buat PO valid
    const resOk = createMockRes();
    await pembelianController.createPembelian(
      {
        user: { id_pengguna: 1 },
        body: {
          kategori: 'Swalayan',
          id_supplier: 1,
          metode_pembayaran: 'Cash',
          items: [{ id_barang: 2, jumlah: 5, harga_satuan: 60000 }]
        }
      },
      resOk
    );
    assert.equal(resOk.statusCode, 201);
    assert.equal(resOk.body.total_biaya, 300000);
  });
});

test('pembelianController [US-22 #28]: kunci state machine PO & tolak pembatalan/edit PO jika hutang sudah dicicil atau stok gudang kurang', async () => {
  // 1. PO status Batal / Dimutasi tidak bisa diubah ke Diterima
  for (const terminalStatus of ['Batal', 'Dimutasi']) {
    let rolledBack = false;
    const mockTerminalConn = {
      async beginTransaction() {},
      async commit() { throw new Error('Should not commit invalid PO transition'); },
      async rollback() { rolledBack = true; },
      release() {},
      async execute(sql) {
        if (sql.includes('FROM pembelian')) {
          return [[{ id_pembelian: 8, status: terminalStatus, metode_pembayaran: 'Cash', total_biaya: 50000 }]];
        }
        return [[]];
      }
    };
    await withStubbedDb({ getConnectionImpl: async () => mockTerminalConn }, async () => {
      const res = createMockRes();
      await pembelianController.updateStatus({ params: { id: '8' }, body: { status: 'Diterima' } }, res);
      assert.equal(res.statusCode, 400);
      assert.equal(rolledBack, true);
    });
  }

  // 2. PO Diterima (Tempo) yang sudah memiliki cicilan hutang tidak boleh direvert ke Batal
  let cicilanRolledBack = false;
  const mockCicilanConn = {
    async beginTransaction() {},
    async commit() { throw new Error('Should not commit revert when installments exist'); },
    async rollback() { cicilanRolledBack = true; },
    release() {},
    async execute(sql) {
      if (sql.includes('FROM pembelian')) {
        return [[{ id_pembelian: 9, status: 'Diterima', metode_pembayaran: 'Tempo', total_biaya: 500000 }]];
      }
      if (sql.includes('FROM hutang_supplier')) {
        return [[{ id_hutang: 3, total_hutang: '500000.00', sisa_hutang: '300000.00', status_lunas: 'Sebagian' }]];
      }
      if (sql.includes('FROM riwayat_cicilan_hutang')) {
        return [[{ total: 1 }]];
      }
      return [[]];
    }
  };
  await withStubbedDb({ getConnectionImpl: async () => mockCicilanConn }, async () => {
    const resRevert = createMockRes();
    await pembelianController.updateStatus({ params: { id: '9' }, body: { status: 'Batal' } }, resRevert);
    assert.equal(resRevert.statusCode, 400);
    assert.match(resRevert.body.message, /cicilan/i);
    assert.equal(cicilanRolledBack, true);

    const resEdit = createMockRes();
    await pembelianController.editPO(
      { params: { id: '9' }, body: { items: [{ id_detail: 1, jumlah: 2, harga_satuan: 1000 }] } },
      resEdit
    );
    assert.equal(resEdit.statusCode, 400);
    assert.match(resEdit.body.message, /cicilan/i);
  });

  // 3. PO Diterima (Cash) tidak boleh direvert jika stok gudang tidak mencukupi
  const mockShortStockConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('FROM pembelian')) {
        return [[{ id_pembelian: 10, status: 'Diterima', metode_pembayaran: 'Cash', total_biaya: 100000 }]];
      }
      if (sql.includes('FROM detail_pembelian')) {
        return [[{ id_barang: 2, jumlah: 10 }]];
      }
      if (sql.includes('FROM barang')) {
        return [[{ stok_gudang: 3, nama_barang: 'Beras 5kg' }]];
      }
      return [[]];
    }
  };
  await withStubbedDb({ getConnectionImpl: async () => mockShortStockConn }, async () => {
    const resShort = createMockRes();
    await pembelianController.updateStatus({ params: { id: '10' }, body: { status: 'Batal' } }, resShort);
    assert.equal(resShort.statusCode, 400);
    assert.match(resShort.body.message, /Stok gudang/i);
  });
});

test('hutangController.bayarHutang [Negatif]: tolak nominal <= 0 dan tolak pembayaran melebihi sisa hutang', async () => {
  const mockConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql) {
      if (sql.includes('SELECT * FROM hutang_supplier')) {
        return [[{ id_hutang: 1, id_pembelian: 7, sisa_hutang: '100000.00' }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    // Nominal <= 0
    const resZero = createMockRes();
    await hutangController.bayarHutang({ params: { id: '1' }, body: { nominal_bayar: 0 } }, resZero);
    assert.equal(resZero.statusCode, 400);

    // Overpayment > sisa_hutang
    const resOver = createMockRes();
    await hutangController.bayarHutang({ params: { id: '1' }, body: { nominal_bayar: 150000 } }, resOver);
    assert.equal(resOver.statusCode, 400);
    assert.match(resOver.body.message, /melebihi sisa hutang/);
  });
});

test('dashboardController.getDashboardData [Positif]: merangkum omzet Swalayan, Grosir, stok kritis, dan grafik', async () => {
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('GROUP BY jenis_transaksi')) {
          return [[
            { jenis_transaksi: 'Swalayan', total_omzet: '200000.00' },
            { jenis_transaksi: 'Grosir', total_omzet: '300000.00' }
          ]];
        }
        if (sql.includes('DATE_SUB(CURDATE()')) {
          return [[{ tanggal: '2026-12-13', omzet_swalayan: '200000.00', omzet_grosir: '300000.00' }]];
        }
        if (sql.includes('LIMIT 5')) {
          return [[{ nota: 1, waktu: '2026-12-13 08:00:00', sektor: 'Swalayan', kasir: 'Kasir 1', total: '200000.00' }]];
        }
        if (sql.includes('FROM barang')) {
          return [[{ nama: 'Gula', kode: '899', stok_swalayan: 2, stok_grosir: 10, min: 10 }]];
        }
        throw new Error('Unexpected SQL: ' + sql);
      }
    },
    async () => {
      const res = createMockRes();
      await dashboardController.getDashboardData({}, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.ringkasan.stokKritis, 1);
      assert.equal(res.body.dataGrafik.length, 1);
      assert.equal(res.body.transaksiTerbaru[0].nota, 'TRX-1');
    }
  );
});
