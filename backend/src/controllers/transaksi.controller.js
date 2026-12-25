const db = require('../config/db');
const { verifySupervisorPin } = require('../utils/supervisorPin');

const createValidationError = (message, statusCode = 400) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

/**
 * Insert a void audit entry into void_log without ever storing plaintext PIN.
 * @param {object} executor - MySQL connection or pool
 * @param {object} entry
 * @returns {Promise<number>} Inserted id_void
 */
const insertVoidLog = async (executor, {
  id_transaksi = null,
  id_barang = null,
  id_kasir,
  id_otorisator,
  alasan,
  supervisor_pin,
  nominal_batal = 0
}) => {
  const [result] = await executor.execute(
    `INSERT INTO void_log (id_transaksi, id_barang, id_kasir, id_otorisator, alasan, supervisor_pin, nominal_batal)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id_transaksi, id_barang, id_kasir, id_otorisator, alasan, supervisor_pin, nominal_batal]
  );
  return result.insertId;
};

// Create new transaction (Kasir)
const createTransaksi = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { jenis_transaksi, total_bayar, items, nrp, metode_pembayaran, nominal_voucher } = req.body;
    const paymentMethod = metode_pembayaran || 'Cash';
    const rawVoucher = nominal_voucher === undefined || nominal_voucher === null || nominal_voucher === ''
      ? 0
      : Number(nominal_voucher);

    if (!Number.isFinite(rawVoucher) || rawVoucher < 0) {
      return res.status(400).json({ message: 'Nominal voucher tidak valid' });
    }
    const voucherAmount = rawVoucher;

    if (!jenis_transaksi || !items || items.length === 0) {
      return res.status(400).json({ message: 'Jenis transaksi dan item wajib diisi' });
    }

    if (jenis_transaksi !== 'Swalayan' && jenis_transaksi !== 'Grosir') {
      return res.status(400).json({ message: 'Jenis transaksi harus Swalayan atau Grosir' });
    }

    const id_pengguna = req.user ? req.user.id_pengguna : null;

    await connection.beginTransaction();

    const waktu_transaksi = new Date();

    const [transaksiResult] = await connection.execute(
      'INSERT INTO transaksi (waktu_transaksi, total_bayar, dibayar_voucher, jenis_transaksi, id_pengguna, nrp, metode_pembayaran) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [waktu_transaksi, total_bayar || 0, 0, jenis_transaksi, id_pengguna, nrp || null, paymentMethod]
    );

    const id_transaksi = transaksiResult.insertId;
    let calculatedTotal = 0;
    let calculatedKeuntungan = 0;

    // Anti-deadlock POS: urutkan item berdasarkan id_barang menaik sebelum melakukan FOR UPDATE row locking
    const orderedItems = [...items].sort((a, b) => Number(a.id_barang) - Number(b.id_barang));

    for (const item of orderedItems) {
      const { id_barang, quantity, diskon } = item;
      const qtyNum = Number(quantity);
      const discount = Number(diskon || 0);

      if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
        throw createValidationError(`Kuantitas untuk barang ID ${id_barang} harus berupa bilangan bulat lebih dari 0`);
      }
      if (!Number.isFinite(discount) || discount < 0) {
        throw createValidationError(`Diskon untuk barang ID ${id_barang} tidak valid`);
      }

      const [barangRows] = await connection.execute('SELECT * FROM barang WHERE id_barang = ? FOR UPDATE', [id_barang]);
      if (barangRows.length === 0) {
        throw createValidationError(`Barang dengan ID ${id_barang} tidak ditemukan`);
      }

      const barang = barangRows[0];
      let unitPrice = 0;
      let subtotal = 0;
      const modal_awal = Number(barang.harga_beli || 0) * qtyNum;

      if (jenis_transaksi === 'Swalayan') {
        if (barang.stok_swalayan < qtyNum) {
          throw createValidationError(`Stok Swalayan tidak mencukupi untuk ${barang.nama_barang}`);
        }
        unitPrice = Number(barang.harga_swalayan || 0);
        subtotal = (unitPrice * qtyNum) - discount;
        if (subtotal < 0) {
          throw createValidationError(`Diskon melebihi total harga untuk ${barang.nama_barang}`);
        }
        calculatedTotal += subtotal;
        calculatedKeuntungan += (subtotal - modal_awal);

        await connection.execute(
          'UPDATE barang SET stok_swalayan = stok_swalayan - ? WHERE id_barang = ?',
          [qtyNum, id_barang]
        );
      } else if (jenis_transaksi === 'Grosir') {
        if (barang.stok_grosir < qtyNum) {
          throw createValidationError(`Stok Grosir tidak mencukupi untuk ${barang.nama_barang}`);
        }
        unitPrice = Number(barang.harga_grosir || 0);
        subtotal = (unitPrice * qtyNum) - discount;
        if (subtotal < 0) {
          throw createValidationError(`Diskon melebihi total harga untuk ${barang.nama_barang}`);
        }
        calculatedTotal += subtotal;
        calculatedKeuntungan += (subtotal - modal_awal);

        await connection.execute(
          'UPDATE barang SET stok_grosir = stok_grosir - ? WHERE id_barang = ?',
          [qtyNum, id_barang]
        );
      }

      await connection.execute(
        'INSERT INTO detail_transaksi (id_transaksi, id_barang, quantity_barang, harga_satuan, diskon, subtotal, snapshot_nama_barang, snapshot_harga_beli) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id_transaksi, id_barang, qtyNum, unitPrice, discount, subtotal, barang.nama_barang, barang.harga_beli || 0]
      );
    }

    if (voucherAmount > 0) {
      if (jenis_transaksi !== 'Swalayan') {
        throw createValidationError('Pembayaran voucher hanya berlaku di unit Kasir Swalayan dan tidak berlaku di Kasir Grosir.');
      }
      if (!nrp) throw createValidationError('Pembayaran voucher hanya bisa digunakan oleh anggota.');
      if (calculatedTotal < 100000) {
        throw createValidationError('Voucher hanya dapat digunakan dengan minimal pembelanjaan Rp 100.000.');
      }
      if (voucherAmount % 100000 !== 0) {
        throw createValidationError('Penggunaan voucher harus dalam kelipatan Rp 100.000 (jatah per bulan).');
      }
      if (voucherAmount > calculatedTotal) {
        throw createValidationError(`Nominal voucher (${voucherAmount}) melebihi total belanja (${calculatedTotal}).`);
      }

      const [anggotaRows] = await connection.execute('SELECT * FROM anggota WHERE nrp = ? FOR UPDATE', [nrp]);
      if (anggotaRows.length === 0) throw createValidationError('Anggota tidak ditemukan.');

      const anggota = anggotaRows[0];
      if (voucherAmount > parseFloat(anggota.saldo_voucher)) {
        throw createValidationError('Saldo voucher anggota tidak mencukupi.');
      }

      // Potong saldo anggota
      await connection.execute(
        'UPDATE anggota SET saldo_voucher = saldo_voucher - ? WHERE nrp = ?',
        [voucherAmount, nrp]
      );
    }

    await connection.execute(
      'UPDATE transaksi SET total_bayar = ?, total_keuntungan = ?, dibayar_voucher = ? WHERE id_transaksi = ?',
      [calculatedTotal, calculatedKeuntungan, voucherAmount, id_transaksi]
    );

    await connection.execute(
      `INSERT INTO jurnal_akuntansi (keterangan, akun_debit, akun_kredit, nominal, id_transaksi_referensi, jenis_referensi) 
       VALUES (?, 'Kas', 'Penjualan', ?, ?, 'Penjualan')`,
      [`Penjualan ${jenis_transaksi} ID ${id_transaksi}`, calculatedTotal, id_transaksi]
    );

    await connection.commit();

    res.status(201).json({
      message: 'Transaksi berhasil',
      id_transaksi: id_transaksi,
      total_bayar: calculatedTotal
    });

  } catch (error) {
    if (connection) await connection.rollback();
    const statusCode = error.statusCode || 500;
    if (statusCode >= 500) {
      console.error('Error creating transaksi:', error);
    }
    res.status(statusCode).json({
      message: statusCode >= 500
        ? 'Terjadi kesalahan pada server saat memproses transaksi.'
        : error.message
    });
  } finally {
    if (connection) connection.release();
  }
};

// Get all transactions
const getTransaksi = async (req, res) => {
  try {
    const [transaksi] = await db.execute(`
      SELECT t.*, p.nama_pengguna as nama_kasir, a.nama as nama_anggota 
      FROM transaksi t 
      LEFT JOIN pengguna p ON t.id_pengguna = p.id_pengguna
      LEFT JOIN anggota a ON t.nrp = a.nrp
      ORDER BY t.waktu_transaksi DESC
    `);
    res.status(200).json(transaksi);
  } catch (error) {
    console.error('Error fetching transaksi:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// Get transaction by ID (with details)
const getTransaksiById = async (req, res) => {
  try {
    const { id } = req.params;

    // Get header
    const [transaksiRows] = await db.execute(`
      SELECT t.*, p.nama_pengguna as nama_kasir, a.nama as nama_anggota 
      FROM transaksi t 
      LEFT JOIN pengguna p ON t.id_pengguna = p.id_pengguna
      LEFT JOIN anggota a ON t.nrp = a.nrp
      WHERE t.id_transaksi = ?
    `, [id]);

    if (transaksiRows.length === 0) {
      return res.status(404).json({ message: 'Transaksi tidak ditemukan' });
    }

    // Get details
    const [details] = await db.execute(`
      SELECT dt.*, COALESCE(b.nama_barang, dt.snapshot_nama_barang) as nama_barang, b.barcode, b.satuan_swalayan, b.satuan_grosir 
      FROM detail_transaksi dt
      LEFT JOIN barang b ON dt.id_barang = b.id_barang
      WHERE dt.id_transaksi = ?
    `, [id]);

    const result = {
      ...transaksiRows[0],
      items: details
    };

    res.status(200).json(result);
  } catch (error) {
    console.error('Error fetching transaksi by ID:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

/**
 * Authorize voiding an item from cashier cart using supervisor PIN and record it in void_log.
 */
const voidItemKeranjang = async (req, res) => {
  try {
    const {
      id_transaksi = null,
      id_barang = null,
      alasan,
      supervisor_pin,
      pin,
      username,
      id_supervisor,
      nominal_batal,
      subtotal,
      harga_satuan,
      quantity
    } = req.body;

    if (!alasan || String(alasan).trim() === '') {
      return res.status(400).json({ message: 'Alasan pembatalan wajib diisi' });
    }

    const calculatedNominal = nominal_batal !== undefined
      ? Number(nominal_batal)
      : subtotal !== undefined
        ? Number(subtotal)
        : (Number(harga_satuan || 0) * Number(quantity || 0));

    if (Number.isNaN(calculatedNominal) || calculatedNominal < 0) {
      return res.status(400).json({ message: 'Nominal batal tidak valid' });
    }

    if (id_barang !== null && id_barang !== undefined && id_barang !== '') {
      const [barangRows] = await db.execute('SELECT id_barang FROM barang WHERE id_barang = ?', [id_barang]);
      if (barangRows.length === 0) {
        return res.status(404).json({ message: `Barang dengan ID ${id_barang} tidak ditemukan` });
      }
    }

    const supCheck = await verifySupervisorPin({
      executor: db,
      pin: supervisor_pin !== undefined ? supervisor_pin : pin,
      username,
      id_supervisor
    });

    if (!supCheck.valid) {
      return res.status(supCheck.status).json({ message: supCheck.message });
    }

    const idKasir = req.user ? req.user.id_pengguna : supCheck.supervisor.id_pengguna;
    const normalizedIdTransaksi = id_transaksi ? Number(id_transaksi) : null;
    const normalizedIdBarang = id_barang ? Number(id_barang) : null;

    const idVoid = await insertVoidLog(db, {
      id_transaksi: normalizedIdTransaksi,
      id_barang: normalizedIdBarang,
      id_kasir: idKasir,
      id_otorisator: supCheck.supervisor.id_pengguna,
      alasan: String(alasan).trim(),
      supervisor_pin: supCheck.supervisor.hashedPin,
      nominal_batal: calculatedNominal
    });

    res.status(201).json({
      message: 'Otorisasi void item berhasil dicatat',
      authorized: true,
      data: {
        id_void: idVoid,
        id_transaksi: normalizedIdTransaksi,
        id_barang: normalizedIdBarang,
        id_kasir: idKasir,
        id_otorisator: supCheck.supervisor.id_pengguna,
        otorisator: {
          id_pengguna: supCheck.supervisor.id_pengguna,
          username: supCheck.supervisor.username,
          nama_pengguna: supCheck.supervisor.nama_pengguna,
          nama_role: supCheck.supervisor.nama_role
        },
        alasan: String(alasan).trim(),
        nominal_batal: calculatedNominal
      }
    });
  } catch (error) {
    console.error('Error void item keranjang:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat mencatat void item.' });
  }
};

/**
 * Retrieve void audit logs for Supervisor / Admin Sistem without exposing PIN hashes.
 */
const getVoidLogs = async (req, res) => {
  try {
    const [logs] = await db.execute(`
      SELECT v.id_void, v.id_transaksi, v.id_barang, v.id_kasir, v.id_otorisator,
             v.alasan, v.nominal_batal, v.timestamp,
             k.nama_pengguna AS nama_kasir, k.username AS username_kasir,
             o.nama_pengguna AS nama_otorisator, o.username AS username_otorisator,
             b.nama_barang
      FROM void_log v
      LEFT JOIN pengguna k ON v.id_kasir = k.id_pengguna
      LEFT JOIN pengguna o ON v.id_otorisator = o.id_pengguna
      LEFT JOIN barang b ON v.id_barang = b.id_barang
      ORDER BY v.timestamp DESC, v.id_void DESC
    `);
    res.status(200).json(logs);
  } catch (error) {
    console.error('Error fetching void logs:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

const voidTransaksi = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { id } = req.params;
    const { supervisor_pin, pin, username, id_supervisor, alasan } = req.body || {};

    if (!alasan || String(alasan).trim() === '') {
      return res.status(400).json({ message: 'Alasan pembatalan wajib diisi' });
    }

    const supCheck = await verifySupervisorPin({
      executor: db,
      pin: supervisor_pin !== undefined ? supervisor_pin : pin,
      username,
      id_supervisor
    });

    if (!supCheck.valid) {
      return res.status(supCheck.status).json({ message: supCheck.message });
    }

    await connection.beginTransaction();

    const [transaksiRows] = await connection.execute('SELECT * FROM transaksi WHERE id_transaksi = ? FOR UPDATE', [id]);
    if (transaksiRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Transaksi tidak ditemukan' });
    }
    const transaksi = transaksiRows[0];

    if (transaksi.status === 'Dibatalkan' || Number(transaksi.total_bayar) === 0) {
      await connection.rollback();
      return res.status(400).json({ message: 'Transaksi ini sudah dibatalkan sebelumnya' });
    }

    // Kembalikan stok secara deterministik dengan row lock FOR UPDATE untuk mencegah race/deadlock
    const [details] = await connection.execute('SELECT * FROM detail_transaksi WHERE id_transaksi = ?', [id]);
    const orderedDetails = [...details].sort((a, b) => Number(a.id_barang) - Number(b.id_barang));
    for (const item of orderedDetails) {
      await connection.execute('SELECT id_barang FROM barang WHERE id_barang = ? FOR UPDATE', [item.id_barang]);
      if (transaksi.jenis_transaksi === 'Swalayan') {
        await connection.execute('UPDATE barang SET stok_swalayan = stok_swalayan + ? WHERE id_barang = ?', [item.quantity_barang, item.id_barang]);
      } else if (transaksi.jenis_transaksi === 'Grosir') {
        await connection.execute('UPDATE barang SET stok_grosir = stok_grosir + ? WHERE id_barang = ?', [item.quantity_barang, item.id_barang]);
      }
    }

    // Kembalikan saldo voucher anggota dengan FOR UPDATE jika transaksi menggunakan voucher
    const voucherUsed = parseFloat(transaksi.dibayar_voucher || 0);
    if (transaksi.nrp && voucherUsed > 0) {
      await connection.execute('SELECT nrp FROM anggota WHERE nrp = ? FOR UPDATE', [transaksi.nrp]);
      await connection.execute(
        'UPDATE anggota SET saldo_voucher = saldo_voucher + ? WHERE nrp = ?',
        [voucherUsed, transaksi.nrp]
      );
    }

    // Catat ke void_log
    const idKasir = transaksi.id_pengguna || (req.user ? req.user.id_pengguna : supCheck.supervisor.id_pengguna);
    const singleBarangId = details.length === 1 ? details[0].id_barang : null;
    const idVoid = await insertVoidLog(connection, {
      id_transaksi: Number(id),
      id_barang: singleBarangId,
      id_kasir: idKasir,
      id_otorisator: supCheck.supervisor.id_pengguna,
      alasan: String(alasan).trim(),
      supervisor_pin: supCheck.supervisor.hashedPin,
      nominal_batal: Number(transaksi.total_bayar)
    });

    // Void non-destruktif: tandai status Dibatalkan tanpa menolkan nilai historis transaksi
    await connection.execute(
      "UPDATE transaksi SET status = 'Dibatalkan' WHERE id_transaksi = ?",
      [id]
    );

    // Jurnal pembalik
    await connection.execute(
      `INSERT INTO jurnal_akuntansi (keterangan, akun_debit, akun_kredit, nominal, id_transaksi_referensi, jenis_referensi) 
       VALUES (?, 'Retur Penjualan', 'Kas', ?, ?, 'Penjualan')`,
      [`Void Penjualan ID ${id}`, transaksi.total_bayar, id]
    );

    await connection.commit();
    res.status(200).json({
      message: 'Transaksi berhasil dibatalkan (void)',
      id_void: idVoid,
      otorisator: {
        id_pengguna: supCheck.supervisor.id_pengguna,
        username: supCheck.supervisor.username,
        nama_pengguna: supCheck.supervisor.nama_pengguna
      }
    });

  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error void transaksi:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat membatalkan transaksi.' });
  } finally {
    if (connection) connection.release();
  }
};

module.exports = {
  createTransaksi,
  getTransaksi,
  getTransaksiById,
  voidItemKeranjang,
  getVoidLogs,
  voidTransaksi
};
