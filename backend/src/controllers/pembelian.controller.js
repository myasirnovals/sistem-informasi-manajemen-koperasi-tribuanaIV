const crypto = require('crypto');
const db = require('../config/db');
const { migrateMutasiStok } = require('../../migrations/migration_mutasi_stok');

const createHttpError = (statusCode, message) => {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
};

const ALLOWED_PO_TRANSITIONS = {
  'Belum di Order': ['Dipesan', 'Diterima', 'Ditunda', 'Batal'],
  Dipesan: ['Diterima', 'Ditunda', 'Batal'],
  Ditunda: ['Dipesan', 'Diterima', 'Batal'],
  Diterima: ['Dimutasi', 'Ditunda', 'Batal'],
  Dimutasi: [],
  Batal: []
};

const generatePoMutasiCode = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `MUT-PO-${y}${m}${d}-${suffix}`;
};

/**
 * Prevent deleting or overwriting supplier debt if any installment has already been recorded.
 * Prevents CASCADE deletion of riwayat_cicilan_hutang.
 */
const ensurePoHasNoInstallments = async (connection, id_pembelian) => {
  const [hutangRows] = await connection.execute(
    'SELECT id_hutang, total_hutang, sisa_hutang, status_lunas FROM hutang_supplier WHERE id_pembelian = ? FOR UPDATE',
    [id_pembelian]
  );
  if (hutangRows.length === 0) return null;

  const hutang = hutangRows[0];
  const [cicilanRows] = await connection.execute(
    'SELECT COUNT(*) AS total FROM riwayat_cicilan_hutang WHERE id_hutang = ?',
    [hutang.id_hutang]
  );
  const cicilanCount = Number(cicilanRows?.[0]?.total || 0);
  const hasPaidAmount = Number(hutang.sisa_hutang || 0) < Number(hutang.total_hutang || 0);
  if (cicilanCount > 0 || hasPaidAmount || (hutang.status_lunas && hutang.status_lunas !== 'Belum Lunas')) {
    throw createHttpError(400, 'PO tidak dapat diubah atau dibatalkan karena hutang supplier sudah memiliki riwayat cicilan.');
  }
  return hutang;
};

const insertPoMutasiAudit = async (connection, {
  id_barang,
  nama_barang,
  barcode = null,
  id_pengguna = null,
  tujuan,
  jumlah,
  stok_gudang_sebelum,
  stok_gudang_sesudah,
  stok_tujuan_sebelum,
  stok_tujuan_sesudah,
  catatan = null
}) => {
  const insertSql = `
    INSERT INTO mutasi_stok (
      kode_mutasi, id_barang, snapshot_nama_barang, snapshot_barcode,
      id_pengguna, tujuan, jumlah,
      stok_gudang_sebelum, stok_gudang_sesudah,
      stok_tujuan_sebelum, stok_tujuan_sesudah, catatan
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;
  const params = [
    generatePoMutasiCode(),
    id_barang,
    nama_barang,
    barcode,
    id_pengguna,
    tujuan,
    jumlah,
    stok_gudang_sebelum,
    stok_gudang_sesudah,
    stok_tujuan_sebelum,
    stok_tujuan_sesudah,
    catatan
  ];
  try {
    await connection.execute(insertSql, params);
  } catch (err) {
    if (err && err.code === 'ER_NO_SUCH_TABLE') {
      await migrateMutasiStok(connection);
      await connection.execute(insertSql, params);
    } else {
      throw err;
    }
  }
};

exports.getAllPembelian = async (req, res) => {
  try {
    const [pembelian] = await db.execute(`
      SELECT p.*, u.nama_pengguna as admin_pembelian, s.nama_supplier
      FROM pembelian p
      JOIN pengguna u ON p.id_pengguna = u.id_pengguna
      LEFT JOIN supplier s ON p.id_supplier = s.id_supplier
      ORDER BY p.waktu_pembelian DESC
    `);
    res.status(200).json(pembelian);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Terjadi kesalahan internal server' });
  }
};

exports.getPembelianById = async (req, res) => {
  try {
    const { id } = req.params;
    const [pembelianRows] = await db.execute(`
      SELECT p.*, u.nama_pengguna as admin_pembelian, s.nama_supplier
      FROM pembelian p
      JOIN pengguna u ON p.id_pengguna = u.id_pengguna
      LEFT JOIN supplier s ON p.id_supplier = s.id_supplier
      WHERE p.id_pembelian = ?
    `, [id]);
    
    if (pembelianRows.length === 0) {
      return res.status(404).json({ message: 'Data pembelian tidak ditemukan' });
    }

    const [details] = await db.execute(`
      SELECT dp.*, b.barcode, b.harga_swalayan, b.harga_grosir, b.satuan_swalayan, b.satuan_grosir 
      FROM detail_pembelian dp
      LEFT JOIN barang b ON dp.id_barang = b.id_barang
      WHERE dp.id_pembelian = ?
    `, [id]);

    const result = {
      ...pembelianRows[0],
      items: details
    };

    res.status(200).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Terjadi kesalahan internal server' });
  }
};

exports.createPembelian = async (req, res) => {
  const { kategori, id_supplier, items, metode_pembayaran, jatuh_tempo } = req.body;
  const id_pengguna = req.user.id_pengguna;

  if (!kategori || !id_supplier || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ message: 'Data tidak lengkap (kategori, id_supplier, items wajib diisi)' });
  }

  if (jatuh_tempo) {
    const parsedDate = new Date(jatuh_tempo);
    if (Number.isNaN(parsedDate.getTime())) {
      return res.status(400).json({ message: 'Format tanggal jatuh tempo tidak valid' });
    }
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dueDate = new Date(parsedDate.getFullYear(), parsedDate.getMonth(), parsedDate.getDate());
    if (dueDate < today) {
      return res.status(400).json({ message: 'Tanggal jatuh tempo tidak boleh di masa lampau' });
    }
  }

  for (const item of items) {
    const qtyNum = Number(item.jumlah);
    const priceNum = Number(item.harga_satuan);
    if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
      return res.status(400).json({ message: 'Jumlah barang pembelian harus bilangan bulat lebih dari 0' });
    }
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      return res.status(400).json({ message: 'Harga satuan pembelian tidak boleh negatif' });
    }
    if (!item.id_barang && item.barang_baru) {
      if (!item.barang_baru.nama_barang || !String(item.barang_baru.nama_barang).trim()) {
        return res.status(400).json({ message: 'Nama barang baru wajib diisi' });
      }
      for (const numField of ['harga_beli', 'harga_swalayan', 'harga_grosir', 'stok_minimal']) {
        if (item.barang_baru[numField] !== undefined && Number(item.barang_baru[numField]) < 0) {
          return res.status(400).json({ message: `Nilai ${numField} tidak boleh negatif` });
        }
      }
    }
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    let total_biaya = 0;
    const status_pembayaran = metode_pembayaran === 'Tempo' ? 'Belum Lunas' : 'Lunas';

    const [pembelianResult] = await connection.execute(
      'INSERT INTO pembelian (kategori, status, id_supplier, id_pengguna, total_biaya, metode_pembayaran, jatuh_tempo, status_pembayaran) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [kategori, 'Belum di Order', id_supplier, id_pengguna, total_biaya, metode_pembayaran || 'Cash', jatuh_tempo || null, status_pembayaran]
    );
    const id_pembelian = pembelianResult.insertId;

    for (const item of items) {
      let { id_barang, jumlah, harga_satuan, barang_baru } = item;
      let snapshot_nama_barang = "";

      if (!id_barang && barang_baru) {
        const { 
          nama_barang, golongan, barcode, 
          harga_beli, harga_swalayan, harga_grosir, 
          stok_minimal, satuan_swalayan, satuan_grosir 
        } = barang_baru;

        const [insertBarang] = await connection.execute(
          `INSERT INTO barang (
            nama_barang, golongan, barcode, 
            harga_beli, harga_swalayan, harga_grosir, 
            stok_swalayan, stok_grosir, stok_minimal, 
            satuan_swalayan, satuan_grosir, stok_gudang, is_konsinyasi
          ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 0, 0)`,
          [
            nama_barang, golongan || null, barcode || null,
            harga_beli || harga_satuan || 0, harga_swalayan || 0, harga_grosir || 0,
            stok_minimal || 10, satuan_swalayan || null, satuan_grosir || null
          ]
        );
        id_barang = insertBarang.insertId;
        snapshot_nama_barang = nama_barang;
      } else {
        const [barangRows] = await connection.execute('SELECT nama_barang FROM barang WHERE id_barang = ?', [id_barang]);
        if (barangRows.length > 0) {
          snapshot_nama_barang = barangRows[0].nama_barang;
        } else {
           throw createHttpError(404, `Barang dengan ID ${id_barang} tidak ditemukan`);
        }
      }

      const subtotal = jumlah * harga_satuan;
      total_biaya += subtotal;

      await connection.execute(
        'INSERT INTO detail_pembelian (id_pembelian, id_barang, snapshot_nama_barang, jumlah, harga_satuan, subtotal) VALUES (?, ?, ?, ?, ?, ?)',
        [id_pembelian, id_barang, snapshot_nama_barang, jumlah, harga_satuan, subtotal]
      );
    }

    await connection.execute(
      'UPDATE pembelian SET total_biaya = ? WHERE id_pembelian = ?',
      [total_biaya, id_pembelian]
    );

    await connection.commit();

    res.status(201).json({ 
       message: 'Pembelian berhasil dibuat', 
       id_pembelian: id_pembelian,
       total_biaya: total_biaya
    });
  } catch (error) {
    await connection.rollback();
    if (error.statusCode && error.statusCode < 500) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error(error);
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ message: 'Data supplier atau barang yang dipilih tidak valid.' });
    }
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat membuat data pembelian.' });
  } finally {
    connection.release();
  }
};

exports.updateStatus = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { status: new_status, catatan_gudang } = req.body;
    const id_pembelian = req.params.id;
    
    if (!['Belum di Order', 'Dipesan', 'Diterima', 'Dimutasi', 'Ditunda', 'Batal'].includes(new_status)) {
       return res.status(400).json({ message: 'Status tidak valid' });
    }

    await connection.beginTransaction();

    const [pembelianRows] = await connection.execute('SELECT * FROM pembelian WHERE id_pembelian = ? FOR UPDATE', [id_pembelian]);
    if (pembelianRows.length === 0) {
      throw new Error("Pembelian tidak ditemukan");
    }

    const pembelian = pembelianRows[0];

    if (pembelian.status === new_status) {
       await connection.rollback();
       return res.status(200).json({ message: "Status tidak ada perubahan" });
    }

    const allowedNext = ALLOWED_PO_TRANSITIONS[pembelian.status] || [];
    if (!allowedNext.includes(new_status)) {
      throw createHttpError(400, `Transisi status PO dari '${pembelian.status}' ke '${new_status}' tidak diizinkan.`);
    }

    // Mutasi logic (Gudang)
    if (new_status === 'Diterima' && pembelian.status !== 'Diterima') {
      const [details] = await connection.execute('SELECT * FROM detail_pembelian WHERE id_pembelian = ?', [id_pembelian]);

      for (const item of details) {
        if (item.id_barang) {
          await connection.execute(
            'UPDATE barang SET stok_gudang = stok_gudang + ?, harga_beli = ? WHERE id_barang = ?',
            [item.jumlah, item.harga_satuan, item.id_barang]
          );
        }
      }

      // Catat Jurnal Pembelian
      await connection.execute(
        `INSERT INTO jurnal_akuntansi (keterangan, akun_debit, akun_kredit, nominal, id_transaksi_referensi, jenis_referensi) 
         VALUES (?, 'Persediaan Barang Dagang', ?, ?, ?, 'Pembelian')`,
        [
          `Pembelian ID ${id_pembelian}`, 
          pembelian.metode_pembayaran === 'Tempo' ? 'Hutang Dagang' : 'Kas', 
          pembelian.total_biaya, 
          id_pembelian
        ]
      );

      // Buat hutang_supplier jika metode_pembayaran = 'Tempo'
      if (pembelian.metode_pembayaran === 'Tempo') {
        await connection.execute(
          `INSERT INTO hutang_supplier (id_pembelian, id_supplier, total_hutang, sisa_hutang, tanggal_jatuh_tempo, status_lunas) 
           VALUES (?, ?, ?, ?, ?, 'Belum Lunas')`,
          [id_pembelian, pembelian.id_supplier, pembelian.total_biaya, pembelian.total_biaya, pembelian.jatuh_tempo]
        );
      }
    }

    // Logika mutasi otomatis (Admin Penjualan)
    if (new_status === 'Dimutasi' && pembelian.status !== 'Dimutasi') {
      const [details] = await connection.execute('SELECT * FROM detail_pembelian WHERE id_pembelian = ?', [id_pembelian]);
      const kolomTujuan = pembelian.kategori === 'Swalayan' ? 'stok_swalayan' : 'stok_grosir';

      for (const item of details) {
        if (item.id_barang) {
          const [bRows] = await connection.execute(
            'SELECT stok_gudang, stok_swalayan, stok_grosir, nama_barang, barcode FROM barang WHERE id_barang = ? FOR UPDATE',
            [item.id_barang]
          );
          if (bRows.length === 0) {
            throw createHttpError(404, `Barang ID ${item.id_barang} tidak ditemukan`);
          }
          const stokGudangSebelum = Number(bRows[0].stok_gudang || 0);
          const jumlahMutasi = Number(item.jumlah || 0);
          if (stokGudangSebelum < jumlahMutasi) {
            throw createHttpError(400, `Stok gudang tidak mencukupi untuk mutasi ${bRows[0].nama_barang}`);
          }
          const stokTujuanSebelum = Number(bRows[0][kolomTujuan] || 0);
          await connection.execute(
            `UPDATE barang SET stok_gudang = stok_gudang - ?, ${kolomTujuan} = ${kolomTujuan} + ? WHERE id_barang = ?`,
            [jumlahMutasi, jumlahMutasi, item.id_barang]
          );
          await insertPoMutasiAudit(connection, {
            id_barang: item.id_barang,
            nama_barang: bRows[0].nama_barang,
            barcode: bRows[0].barcode || null,
            id_pengguna: req.user?.id_pengguna || null,
            tujuan: pembelian.kategori === 'Swalayan' ? 'Swalayan' : 'Grosir',
            jumlah: jumlahMutasi,
            stok_gudang_sebelum: stokGudangSebelum,
            stok_gudang_sesudah: stokGudangSebelum - jumlahMutasi,
            stok_tujuan_sebelum: stokTujuanSebelum,
            stok_tujuan_sesudah: stokTujuanSebelum + jumlahMutasi,
            catatan: `Mutasi otomatis PO #${id_pembelian}`
          });
        }
      }
    }

    // Rollback stok opsional saat revert dari 'Diterima'
    if (pembelian.status === 'Diterima' && new_status !== 'Diterima' && new_status !== 'Dimutasi') {
      if (pembelian.metode_pembayaran === 'Tempo') {
        await ensurePoHasNoInstallments(connection, id_pembelian);
      }

      const [details] = await connection.execute('SELECT * FROM detail_pembelian WHERE id_pembelian = ?', [id_pembelian]);
      for (const item of details) {
        if (item.id_barang) {
          const [bRows] = await connection.execute(
            'SELECT stok_gudang, nama_barang FROM barang WHERE id_barang = ? FOR UPDATE',
            [item.id_barang]
          );
          if (bRows.length > 0 && Number(bRows[0].stok_gudang || 0) < Number(item.jumlah || 0)) {
            throw createHttpError(400, `Stok gudang ${bRows[0].nama_barang} tidak mencukupi untuk pembatalan penerimaan PO.`);
          }
        }
      }

      for (const item of details) {
        if (item.id_barang) {
          await connection.execute(
            'UPDATE barang SET stok_gudang = stok_gudang - ? WHERE id_barang = ?',
            [item.jumlah, item.id_barang]
          );
        }
      }
      
      // Hapus Jurnal Pembelian jika dibatalkan/direvert
      await connection.execute(
        `DELETE FROM jurnal_akuntansi WHERE id_transaksi_referensi = ? AND jenis_referensi = 'Pembelian'`,
        [id_pembelian]
      );
      
      if (pembelian.metode_pembayaran === 'Tempo') {
        await connection.execute(`DELETE FROM hutang_supplier WHERE id_pembelian = ?`, [id_pembelian]);
      }
    }

    if (catatan_gudang !== undefined) {
      await connection.execute('UPDATE pembelian SET catatan_gudang = ? WHERE id_pembelian = ?', [catatan_gudang, id_pembelian]);
    }

    await connection.execute('UPDATE pembelian SET status = ? WHERE id_pembelian = ?', [new_status, id_pembelian]);
    
    await connection.commit();
    res.status(200).json({ message: "Status berhasil diupdate" });
  } catch (error) {
    await connection.rollback();
    if (error.statusCode && error.statusCode < 500) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error(error);
    if (error.message === "Pembelian tidak ditemukan") {
        return res.status(404).json({ message: error.message });
    }
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat memperbarui status pembelian.' });
  } finally {
    connection.release();
  }
};

exports.editPO = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { id } = req.params;
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Item PO wajib diisi' });
    }
    for (const item of items) {
      const qtyNum = Number(item.jumlah);
      const priceNum = Number(item.harga_satuan);
      if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
        return res.status(400).json({ message: 'Jumlah barang PO harus bilangan bulat lebih dari 0' });
      }
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        return res.status(400).json({ message: 'Harga satuan PO tidak boleh negatif' });
      }
    }

    await connection.beginTransaction();

    const [poRows] = await connection.execute('SELECT * FROM pembelian WHERE id_pembelian = ? FOR UPDATE', [id]);
    if (poRows.length === 0) {
      throw createHttpError(404, 'Pembelian tidak ditemukan');
    }
    const currentPo = poRows[0];
    if (['Dimutasi', 'Batal'].includes(currentPo.status)) {
      throw createHttpError(400, `PO berstatus '${currentPo.status}' tidak dapat diubah lagi.`);
    }
    if (currentPo.metode_pembayaran === 'Tempo') {
      await ensurePoHasNoInstallments(connection, id);
    }

    let total_biaya = 0;
    
    for (const item of items) {
      const subtotal = Number(item.jumlah) * Number(item.harga_satuan);
      total_biaya += subtotal;

      await connection.execute(
        'UPDATE detail_pembelian SET jumlah = ?, harga_satuan = ?, subtotal = ? WHERE id_detail = ? AND id_pembelian = ?',
        [Number(item.jumlah), Number(item.harga_satuan), subtotal, item.id_detail, id]
      );
    }

    await connection.execute('UPDATE pembelian SET total_biaya = ? WHERE id_pembelian = ?', [total_biaya, id]);

    // Update hutang_supplier jika ada dan belum dicicil
    await connection.execute(
      'UPDATE hutang_supplier SET total_hutang = ?, sisa_hutang = ? WHERE id_pembelian = ?',
      [total_biaya, total_biaya, id]
    );

    // Update Jurnal Akuntansi nominal
    await connection.execute(
      "UPDATE jurnal_akuntansi SET nominal = ? WHERE id_transaksi_referensi = ? AND jenis_referensi = 'Pembelian'",
      [total_biaya, id]
    );

    await connection.commit();
    res.status(200).json({ message: 'PO berhasil diperbarui' });
  } catch (error) {
    await connection.rollback();
    if (error.statusCode && error.statusCode < 500) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error(error);
    res.status(500).json({ message: 'Terjadi kesalahan saat mengedit PO' });
  } finally {
    connection.release();
  }
};

exports.mutasiPO = async (req, res) => {
  const connection = await db.getConnection();
  try {
    const { id } = req.params;
    const { mutasi_items, keterangan_mutasi } = req.body;

    if (!Array.isArray(mutasi_items) || mutasi_items.length === 0) {
      return res.status(400).json({ message: 'Data mutasi tidak boleh kosong' });
    }

    await connection.beginTransaction();

    const [pembelianRows] = await connection.execute('SELECT * FROM pembelian WHERE id_pembelian = ? FOR UPDATE', [id]);
    if (pembelianRows.length === 0) throw createHttpError(404, 'Pembelian tidak ditemukan');
    
    const pembelian = pembelianRows[0];
    if (pembelian.status !== 'Diterima') {
      throw createHttpError(400, `Mutasi PO hanya dapat dilakukan ketika status PO adalah 'Diterima' (saat ini: '${pembelian.status}').`);
    }

    const kolomTujuan = pembelian.kategori === 'Swalayan' ? 'stok_swalayan' : 'stok_grosir';

    let allMutated = true;

    for (const mItem of mutasi_items) {
      const jumlahMutasi = Number(mItem.jumlah_mutasi || 0);
      if (!Number.isInteger(jumlahMutasi) || jumlahMutasi < 0) {
        throw createHttpError(400, `Jumlah mutasi tidak valid untuk barang ID ${mItem.id_barang}`);
      }
      if (jumlahMutasi > 0 || mItem.harga_beli !== undefined) {
        const [barang] = await connection.execute(
          'SELECT stok_gudang, stok_swalayan, stok_grosir, nama_barang, barcode FROM barang WHERE id_barang = ? FOR UPDATE',
          [mItem.id_barang]
        );
        if (barang.length === 0) {
          throw createHttpError(404, `Barang dengan ID ${mItem.id_barang} tidak ditemukan`);
        }

        const stokGudangSebelum = Number(barang[0].stok_gudang || 0);
        const stokTujuanSebelum = Number(barang[0][kolomTujuan] || 0);

        if (jumlahMutasi > 0 && stokGudangSebelum < jumlahMutasi) {
          throw createHttpError(400, `Stok gudang tidak mencukupi untuk barang ID ${mItem.id_barang}`);
        }

        // Update data master (Harga & Satuan) jika dikirim dari frontend
        if (mItem.harga_beli !== undefined) {
          await connection.execute(
            `UPDATE barang SET 
              harga_beli = ?, harga_swalayan = ?, harga_grosir = ?, 
              satuan_swalayan = ?, satuan_grosir = ? 
             WHERE id_barang = ?`,
            [
              mItem.harga_beli, mItem.harga_swalayan, mItem.harga_grosir,
              mItem.satuan_swalayan || null, mItem.satuan_grosir || null,
              mItem.id_barang
            ]
          );
        }
        
        if (jumlahMutasi > 0) {
          await connection.execute(
            `UPDATE barang SET stok_gudang = stok_gudang - ?, ${kolomTujuan} = ${kolomTujuan} + ? WHERE id_barang = ?`,
            [jumlahMutasi, jumlahMutasi, mItem.id_barang]
          );

          await connection.execute(
            'UPDATE detail_pembelian SET jumlah_dimutasi = jumlah_dimutasi + ? WHERE id_detail = ?',
            [jumlahMutasi, mItem.id_detail]
          );

          await insertPoMutasiAudit(connection, {
            id_barang: mItem.id_barang,
            nama_barang: barang[0].nama_barang,
            barcode: barang[0].barcode || null,
            id_pengguna: req.user?.id_pengguna || null,
            tujuan: pembelian.kategori === 'Swalayan' ? 'Swalayan' : 'Grosir',
            jumlah: jumlahMutasi,
            stok_gudang_sebelum: stokGudangSebelum,
            stok_gudang_sesudah: stokGudangSebelum - jumlahMutasi,
            stok_tujuan_sebelum: stokTujuanSebelum,
            stok_tujuan_sesudah: stokTujuanSebelum + jumlahMutasi,
            catatan: keterangan_mutasi || `Mutasi PO #${id}`
          });
        }
      }

      // Check if this item is fully mutated now
      const [det] = await connection.execute('SELECT jumlah, jumlah_dimutasi FROM detail_pembelian WHERE id_detail = ?', [mItem.id_detail]);
      if (!det || det.length === 0 || Number(det[0].jumlah) > Number(det[0].jumlah_dimutasi)) {
        allMutated = false;
      }
    }

    // Gabungkan keterangan_mutasi jika sudah ada sebelumnya
    let newKet = keterangan_mutasi || null;
    if (pembelian.keterangan_mutasi) {
      if (keterangan_mutasi) {
        newKet = pembelian.keterangan_mutasi + "\n" + keterangan_mutasi;
      } else {
        newKet = pembelian.keterangan_mutasi;
      }
    }

    let nextStatus = pembelian.status;
    if (allMutated) {
      nextStatus = 'Dimutasi';
    }

    await connection.execute(
      'UPDATE pembelian SET status = ?, keterangan_mutasi = ? WHERE id_pembelian = ?',
      [nextStatus, newKet, id]
    );

    await connection.commit();
    res.status(200).json({ message: 'Mutasi parsial berhasil', status_baru: nextStatus });
  } catch (error) {
    await connection.rollback();
    if (error.statusCode && error.statusCode < 500) {
      return res.status(error.statusCode).json({ message: error.message });
    }
    console.error(error);
    res.status(500).json({ message: 'Terjadi kesalahan saat memutasi PO' });
  } finally {
    connection.release();
  }
};
