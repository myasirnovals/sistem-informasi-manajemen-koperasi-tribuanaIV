const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const db = require('../src/config/db');
const supplierController = require('../src/controllers/supplier.controller');
const barangController = require('../src/controllers/barang.controller');
const anggotaController = require('../src/controllers/anggota.controller');
const userController = require('../src/controllers/user.controller');
const pembelianController = require('../src/controllers/pembelian.controller');

const SUPPLIER_CTRL_PATH = path.resolve(__dirname, '../src/controllers/supplier.controller.js');
const BARANG_CTRL_PATH = path.resolve(__dirname, '../src/controllers/barang.controller.js');
const ANGGOTA_CTRL_PATH = path.resolve(__dirname, '../src/controllers/anggota.controller.js');
const USER_CTRL_PATH = path.resolve(__dirname, '../src/controllers/user.controller.js');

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

function reloadClean(modulePath) {
  delete require.cache[modulePath];
  return require(modulePath);
}

// ============================================================================
// 1. AUDIT FORMAT TELEPON DOMESTIK SUPPLIER (MIN 10, MAX 13 DIGIT, AWAL '0')
// ============================================================================
test('Factual Audit [Supplier Kontak]: terima 10-13 digit diawali 0; tolak <10, >13, tanpa 0, atau non-digit', async () => {
  const origExecute = db.execute;
  db.execute = async (sql) => {
    if (sql.includes('INSERT INTO supplier')) return [{ insertId: 99 }];
    return [[]];
  };

  try {
    const ctrl = reloadClean(SUPPLIER_CTRL_PATH);

    // Positif: nomor telepon domestik yang valid (10 s.d. 13 digit diawali '0')
    for (const validPhone of ['0812345678', '0215551234', '081234567890', '0812345678901']) {
      const res = createMockRes();
      await ctrl.createSupplier(
        { body: { nama_supplier: 'PT Pemasok Faktual', kontak: validPhone, alamat: 'Jl. Batujajar No. 1' } },
        res
      );
      assert.equal(res.statusCode, 201, `Nomor valid ${validPhone} harus diterima (201)`);
    }

    // Negatif: tidak sesuai format domestik 10-13 digit diawali '0' -> wajib ditolak 400
    const invalidPhones = [
      ['0812345', '7 digit (terlalu pendek, < 10 digit)'],
      ['081234567', '9 digit (< 10 digit)'],
      ['08123456789012', '14 digit (> 13 digit)'],
      ['0'.repeat(79), '79 digit (ekstrim panjang)'],
      ['81234567890', '11 digit tanpa angka 0 di depan'],
      ['6281234567890', 'awalan 62 bukan format domestik 0'],
      ['---', 'hanya tanda baca tanpa digit telepon'],
    ];

    for (const [phone, reason] of invalidPhones) {
      const res = createMockRes();
      await ctrl.createSupplier(
        { body: { nama_supplier: 'PT Uji Telepon', kontak: phone, alamat: 'Bandung' } },
        res
      );
      assert.equal(
        res.statusCode,
        400,
        `Kontak non-faktual "${phone}" (${reason}) seharusnya ditolak HTTP 400, namun mendapat HTTP ${res.statusCode}`
      );
    }
  } finally {
    db.execute = origExecute;
  }
});

// ============================================================================
// 2. AUDIT NILAI FAKTUAL MASTER BARANG (HARGA >= 0, STOK >= 0, MIN_BELI >= 1)
// ============================================================================
test('Factual Audit [Barang]: terima harga/stok wajar; tolak harga/stok negatif & min_beli/isi_koli <= 0', async () => {
  const origExecute = db.execute;
  db.execute = async (sql) => {
    if (sql.includes('SELECT id_barang FROM barang WHERE barcode')) return [[]];
    if (sql.includes('INSERT INTO barang')) return [{ insertId: 55 }];
    return [[]];
  };

  try {
    const ctrl = reloadClean(BARANG_CTRL_PATH);

    const resOk = createMockRes();
    await ctrl.createBarang(
      {
        body: {
          nama_barang: 'Minyak Goreng 1L',
          golongan: 'FOOD',
          barcode: '8991234567890',
          harga_beli: 15000,
          harga_swalayan: 17500,
          harga_grosir: 16500,
          stok_gudang: 20,
          stok_swalayan: 10,
          stok_grosir: 5,
          min_beli: 1,
          isi_koli: 12,
        }
      },
      resOk
    );
    assert.equal(resOk.statusCode, 201);

    const invalidPayloads = [
      [{ nama_barang: 'Barang Harga Minus', harga_beli: -5000 }, 'harga_beli negatif'],
      [{ nama_barang: 'Barang Jual Minus', harga_beli: 1000, harga_swalayan: -2000 }, 'harga_swalayan negatif'],
      [{ nama_barang: 'Barang Stok Minus', harga_beli: 1000, stok_gudang: -10 }, 'stok_gudang negatif'],
      [{ nama_barang: 'Barang Min Beli 0', harga_beli: 1000, min_beli: 0 }, 'min_beli <= 0'],
      [{ nama_barang: 'Barang Koli Minus', harga_beli: 1000, isi_koli: -2 }, 'isi_koli <= 0'],
    ];

    for (const [body, label] of invalidPayloads) {
      const res = createMockRes();
      await ctrl.createBarang({ body }, res);
      assert.equal(
        res.statusCode,
        400,
        `Payload Barang tidak faktual (${label}) seharusnya ditolak HTTP 400, namun mendapat HTTP ${res.statusCode}`
      );
    }
  } finally {
    db.execute = origExecute;
  }
});

// ============================================================================
// 3. AUDIT NILAI FAKTUAL ANGGOTA (NRP, JENIS ANGGOTA ENUM, SALDO & SIMPANAN)
// ============================================================================
test('Factual Audit [Anggota]: validasi NRP wajar, jenis_anggota resmi (Militer/PNS/PPPK), & saldo >= 0', async () => {
  const origExecute = db.execute;
  db.execute = async (sql) => {
    if (sql.includes('SELECT * FROM anggota WHERE nrp = ?')) return [[{ nrp: '3112001', nama: 'Budi', pangkat: 'Serda' }]];
    return [{ affectedRows: 1 }];
  };

  try {
    const ctrl = reloadClean(ANGGOTA_CTRL_PATH);

    // Tolak jenis_anggota tidak faktual
    const resJenis = createMockRes();
    await ctrl.updateAnggota(
      { params: { nrp: '3112001' }, body: { jenis_anggota: 'BukanPrajurit' } },
      resJenis
    );
    assert.equal(
      resJenis.statusCode,
      400,
      `jenis_anggota tidak valid ('BukanPrajurit') seharusnya ditolak HTTP 400, mendapat HTTP ${resJenis.statusCode}`
    );

    // Tolak saldo_voucher & simpanan negatif (sudah harus 400)
    const resSaldo = createMockRes();
    await ctrl.updateAnggota(
      { params: { nrp: '3112001' }, body: { saldo_voucher: -10000 } },
      resSaldo
    );
    assert.equal(resSaldo.statusCode, 400);

    // Tolak NRP hanya 1 karakter atau simbol tidak wajar pada createAnggota
    db.execute = async () => [[]];
    const resShortNrp = createMockRes();
    await ctrl.createAnggota(
      { body: { nrp: '1', nama: 'Andi', pangkat: 'Praka', jenis_anggota: 'Militer' } },
      resShortNrp
    );
    assert.equal(
      resShortNrp.statusCode,
      400,
      `NRP terlalu pendek ('1') seharusnya ditolak HTTP 400, mendapat HTTP ${resShortNrp.statusCode}`
    );
  } finally {
    db.execute = origExecute;
  }
});

// ============================================================================
// 4. AUDIT PENGGUNA & PO PEMBELIAN (USERNAME/PASSWORD & QTY/HARGA/JATUH TEMPO)
// ============================================================================
test('Factual Audit [Pengguna]: tolak username berspasi/simbol & password < 6 karakter saat update', async () => {
  const origExecute = db.execute;
  db.execute = async (sql) => {
    if (sql.includes('SELECT id_pengguna FROM pengguna WHERE username')) return [[]];
    return [{ affectedRows: 1 }];
  };

  try {
    const ctrl = reloadClean(USER_CTRL_PATH);
    const resBadUser = createMockRes();
    await ctrl.updateUser(
      { params: { id: 2 }, body: { username: 'user spasi', nama_pengguna: 'Kasir 1', id_role: 2, password: '123' } },
      resBadUser
    );
    assert.equal(
      resBadUser.statusCode,
      400,
      `Username berspasi dan password 3 char seharusnya ditolak HTTP 400, mendapat HTTP ${resBadUser.statusCode}`
    );
  } finally {
    db.execute = origExecute;
  }
});

test('Factual Audit [Pembelian PO]: tolak qty <= 0, harga < 0, dan jatuh_tempo lampau', async () => {
  const resNeg = createMockRes();
  await pembelianController.createPembelian(
    {
      user: { id_pengguna: 1 },
      body: {
        kategori: 'Swalayan',
        id_supplier: 1,
        metode_pembayaran: 'Kontrabon',
        jatuh_tempo: '2014-03-14',
        items: [{ id_barang: 2, jumlah: -1000, harga_satuan: -125000 }],
      },
    },
    resNeg
  );
  assert.equal(resNeg.statusCode, 400);
});
