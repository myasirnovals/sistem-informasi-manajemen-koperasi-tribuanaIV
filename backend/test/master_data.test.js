const test = require('node:test');
const assert = require('node:assert/strict');

const db = require('../src/config/db');
const barangController = require('../src/controllers/barang.controller');
const supplierController = require('../src/controllers/supplier.controller');
const anggotaController = require('../src/controllers/anggota.controller');
const voucherController = require('../src/controllers/voucher.controller');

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

test('barangController [Positif & Negatif]: validasi nama wajib 400, duplikat barcode 400, create valid 201, getById 404', async () => {
  // Negatif: nama_barang kosong
  const resNoName = createMockRes();
  await barangController.createBarang({ body: { barcode: '123' } }, resNoName);
  assert.equal(resNoName.statusCode, 400);

  // Negatif: duplikat barcode + supplier
  await withStubbedDb(
    { executeImpl: async () => [[{ id_barang: 5 }]] },
    async () => {
      const resDup = createMockRes();
      await barangController.createBarang({ body: { nama_barang: 'Kopi', barcode: '899001' } }, resDup);
      assert.equal(resDup.statusCode, 400);
    }
  );

  // Positif: create barang valid
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('SELECT id_barang FROM barang')) return [[]];
        if (sql.includes('INSERT INTO barang')) return [{ insertId: 25 }];
        throw new Error('Unexpected SQL: ' + sql);
      }
    },
    async () => {
      const resOk = createMockRes();
      await barangController.createBarang(
        {
          body: {
            nama_barang: 'Teh Celup',
            barcode: '899999',
            harga_beli: 5000,
            harga_swalayan: 6500,
            harga_grosir: 6000,
            stok_swalayan: 20,
            stok_grosir: 10
          }
        },
        resOk
      );
      assert.equal(resOk.statusCode, 201);
      assert.equal(resOk.body.id_barang, 25);
    }
  );

  // Negatif: getBarangById tidak ditemukan -> 404
  await withStubbedDb({ executeImpl: async () => [[]] }, async () => {
    const res404 = createMockRes();
    await barangController.getBarangById({ params: { id: '999' } }, res404);
    assert.equal(res404.statusCode, 404);
  });

  // Positif: deleteBarang melakukan soft delete (is_active = 0) bukan DELETE FROM barang
  let seenDeleteSql = '';
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        seenDeleteSql = sql;
        return [{ affectedRows: 1 }];
      }
    },
    async () => {
      const resDel = createMockRes();
      await barangController.deleteBarang({ params: { id: '25' } }, resDel);
      assert.equal(resDel.statusCode, 200);
      assert.equal(/UPDATE barang SET is_active = 0/i.test(seenDeleteSql), true);
      assert.equal(/DELETE FROM/i.test(seenDeleteSql), false);
    }
  );
});

test('barangController.getAllBarang [DEF-02 / Issue #30]: tipe=swalayan & grosir tidak memfilter id_supplier dan menolak tipe ilegal (400)', async () => {
  const sampleBarang = [
    { id_barang: 20, id_supplier: null, nama_barang: 'Garam Rukyah', stok_swalayan: 110, stok_grosir: 13 }
  ];

  for (const tipe of ['swalayan', 'grosir']) {
    const seenSql = [];
    await withStubbedDb(
      {
        executeImpl: async (sql) => {
          seenSql.push(sql);
          if (sql.includes('COUNT(*)')) return [[{ total: 1 }]];
          return [sampleBarang];
        }
      },
      async () => {
        const res = createMockRes();
        await barangController.getAllBarang({ query: { limit: '10000', tipe } }, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.data.length, 1);
        assert.equal(seenSql.some((s) => /id_supplier\s+IS/i.test(s)), false);
      }
    );
  }

  const resBadTipe = createMockRes();
  await barangController.getAllBarang({ query: { limit: '10', tipe: 'ilegal' } }, resBadTipe);
  assert.equal(resBadTipe.statusCode, 400);
});

test('supplierController [Positif & Negatif]: validasi nama 400, create 201, update/delete 404', async () => {
  const resNoName = createMockRes();
  await supplierController.createSupplier({ body: {} }, resNoName);
  assert.equal(resNoName.statusCode, 400);

  await withStubbedDb(
    { executeImpl: async () => [{ insertId: 10 }] },
    async () => {
      const resOk = createMockRes();
      await supplierController.createSupplier({ body: { nama_supplier: 'PT Sumber Makmur', kontak: '081234567890' } }, resOk);
      assert.equal(resOk.statusCode, 201);
      assert.equal(resOk.body.id, 10);
    }
  );

  await withStubbedDb({ executeImpl: async () => [{ affectedRows: 0 }] }, async () => {
    const resDel404 = createMockRes();
    await supplierController.deleteSupplier({ params: { id: '999' } }, resDel404);
    assert.equal(resDel404.statusCode, 404);
  });
});

test('barangController & supplierController [Issue #38]: HTTP 500 tidak membocorkan error.message SQL/JS mentah dan selalu memakai key message', async () => {
  await withStubbedDb(
    {
      executeImpl: async (sql) => {
        if (sql.includes('SELECT id_barang FROM barang')) return [[]];
        throw new Error("ER_INTERNAL_LEAK: column 'secret_col' unknown in field list");
      }
    },
    async () => {
      const resBrg = createMockRes();
      await barangController.createBarang({ body: { nama_barang: 'Teh Kotak', barcode: '899111' } }, resBrg);
      assert.equal(resBrg.statusCode, 500);
      assert.equal(typeof resBrg.body.message, 'string');
      assert.equal(resBrg.body.message.includes('ER_INTERNAL_LEAK'), false);

      const resSup = createMockRes();
      await supplierController.getAllSuppliers({ query: {} }, resSup);
      assert.equal(resSup.statusCode, 500);
      assert.equal(resSup.body.error, undefined);
      assert.equal(typeof resSup.body.message, 'string');
      assert.equal(resSup.body.message.includes('ER_INTERNAL_LEAK'), false);
    }
  );
});

test('anggotaController [Positif & Negatif]: create valid/duplikat, dan importAnggotaBatch upsert aman saldo voucher', async () => {
  // Negatif: NRP/nama/pangkat kosong
  const resBad = createMockRes();
  await anggotaController.createAnggota({ body: { nrp: '123' } }, resBad);
  assert.equal(resBad.statusCode, 400);

  // Negatif: duplikat NRP
  await withStubbedDb({ executeImpl: async () => [[{ nrp: '001' }]] }, async () => {
    const resDup = createMockRes();
    await anggotaController.createAnggota({ body: { nrp: '001', nama: 'Dup', pangkat: 'Sertu' } }, resDup);
    assert.equal(resDup.statusCode, 400);
  });

  // Negatif: batch impor kosong
  const resEmptyBatch = createMockRes();
  await anggotaController.importAnggotaBatch({ body: { items: [] } }, resEmptyBatch);
  assert.equal(resEmptyBatch.statusCode, 400);

  // Positif: batch impor upsert (anggota lama UPDATE tanpa reset saldo_voucher; anggota baru INSERT saldo_voucher = 100000)
  const executed = [];
  const mockConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql, params) {
      executed.push({ sql, params });
      if (sql.includes('SELECT nrp FROM anggota')) return [[{ nrp: '001' }]];
      return [{ affectedRows: 1 }];
    }
  };

  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const resImport = createMockRes();
    await anggotaController.importAnggotaBatch(
      {
        body: {
          items: [
            { nrp: '001', nama: 'Anggota Lama Updated', pangkat: 'Mayor', jenis_anggota: 'Militer' },
            { nrp: '199001012020011001', nama: 'ASN Baru', pangkat: 'III/a', jenis_anggota: 'PNS' }
          ]
        }
      },
      resImport
    );
    assert.equal(resImport.statusCode, 200);
    assert.equal(resImport.body.summary.updated, 1);
    assert.equal(resImport.body.summary.inserted, 1);

    const updateOld = executed.find((e) => e.sql.startsWith('UPDATE anggota'));
    assert.ok(updateOld);
    assert.equal(updateOld.sql.includes('saldo_voucher'), false); // Saldo voucher anggota lama TIDAK direset!

    const insertNew = executed.find((e) => e.sql.startsWith('INSERT INTO anggota'));
    assert.ok(insertNew);
    assert.equal(insertNew.params[4], 100000); // Anggota baru dapat voucher awal Rp 100.000
  });
});

test('voucherController [Positif, Negatif & BVA]: clamp tanggal 1-28, tolak jika 0 anggota aktif, distribusi sukses', async () => {
  const queries = [];
  const mockConn = {
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async query(sql, params) {
      queries.push({ sql, params });
      if (sql.includes('SELECT * FROM pengaturan_voucher')) {
        return [[{ id: 1, tanggal_distribusi: 1, nominal_voucher: 100000, is_otomatis: 'aktif' }]];
      }
      if (sql.includes('SELECT COUNT(*) as count FROM anggota')) {
        return [[{ count: 0 }]];
      }
      return [{ affectedRows: 1 }];
    }
  };

  // BVA: tanggal_distribusi = 35 harus di-clamp ke 28
  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const resClamp = createMockRes();
    await voucherController.updatePengaturanVoucher(
      { body: { tanggal_distribusi: 35, nominal_voucher: 100000, is_otomatis: 'aktif' } },
      resClamp
    );
    assert.equal(resClamp.statusCode, 200);
    const upd = queries.find((q) => q.sql.includes('UPDATE pengaturan_voucher'));
    assert.equal(upd.params[0], 28);
  });

  // Negatif: distribusi saat 0 anggota aktif -> 400
  await withStubbedDb({ getConnectionImpl: async () => mockConn }, async () => {
    const resZero = createMockRes();
    await voucherController.distribusiVoucher({ body: {}, user: { username: 'admin_sistem' } }, resZero);
    assert.equal(resZero.statusCode, 400);
  });

  // Negatif [US-22 #28]: distribusi ganda dalam periode bulan yang sama ditolak 400
  let dupRolledBack = false;
  const mockDupConn = {
    async beginTransaction() {},
    async commit() { throw new Error('Should not commit duplicate period distribution'); },
    async rollback() { dupRolledBack = true; },
    release() {},
    async query(sql) {
      if (sql.includes('SELECT * FROM pengaturan_voucher')) {
        return [[{ id: 1, tanggal_distribusi: 1, nominal_voucher: 100000, is_otomatis: 'aktif', terakhir_distribusi: new Date() }]];
      }
      if (sql.includes('SELECT id_log FROM log_distribusi_voucher')) {
        return [[{ id_log: 7 }]];
      }
      return [[]];
    }
  };
  await withStubbedDb({ getConnectionImpl: async () => mockDupConn }, async () => {
    const resDupPeriod = createMockRes();
    await voucherController.distribusiVoucher({ body: {}, user: { username: 'admin_sistem' } }, resDupPeriod);
    assert.equal(resDupPeriod.statusCode, 400);
    assert.match(resDupPeriod.body.message, /sudah pernah didistribusikan/i);
    assert.equal(dupRolledBack, true);

    const resNegNom = createMockRes();
    await voucherController.updatePengaturanVoucher({ body: { tanggal_distribusi: 5, nominal_voucher: -50000 } }, resNegNom);
    assert.equal(resNegNom.statusCode, 400);
  });
});
