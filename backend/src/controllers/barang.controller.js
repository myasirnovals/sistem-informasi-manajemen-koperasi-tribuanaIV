const crypto = require('crypto');
const db = require('../config/db');
const { migrateMutasiStok } = require('../../migrations/migration_mutasi_stok');
const { migrateSchemaSync } = require('../../migrations/migration_schema_sync');

const VALID_MUTASI_TUJUAN = {
  Swalayan: 'stok_swalayan',
  Grosir: 'stok_grosir'
};

const VALID_LOKASI_STOK = {
  Gudang: 'stok_gudang',
  Swalayan: 'stok_swalayan',
  Grosir: 'stok_grosir'
};

const VALID_PENYESUAIAN_JENIS = ['Stock Opname', 'Barang Rusak', 'Kedaluwarsa'];
const VALID_RUSAK_JENIS = ['Barang Rusak', 'Kedaluwarsa'];

const generateKodePenyesuaian = (prefix = 'OPN') => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${y}${m}${d}-${suffix}`;
};

/**
 * Generate a unique receipt code for warehouse-to-store stock mutations.
 * @returns {string}
 */
const generateKodeMutasi = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `MUT-${y}${m}${d}-${suffix}`;
};

// Get all barang
const getAllBarang = async (req, res) => {
  try {
    const { page, limit, search, kategori, stok_menipis, tipe, ada_stok_gudang } = req.query;
    
    // If no pagination params are provided, return all (backward compatibility for dropdowns) but limit to 30 to prevent lag
    if (!page && !limit && !search && !kategori && !stok_menipis && !tipe && !ada_stok_gudang) {
      const [barang] = await db.execute('SELECT * FROM barang WHERE is_active = 1 ORDER BY id_barang DESC LIMIT 30');
      return res.status(200).json(barang);
    }

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 30;
    const offset = (pageNum - 1) * limitNum;

    let query = 'SELECT * FROM barang WHERE is_active = 1';
    let countQuery = 'SELECT COUNT(*) as total FROM barang WHERE is_active = 1';
    const queryParams = [];

    if (search) {
      query += ' AND (nama_barang LIKE ? OR barcode LIKE ?)';
      countQuery += ' AND (nama_barang LIKE ? OR barcode LIKE ?)';
      queryParams.push(`%${search}%`, `%${search}%`);
    }

    if (kategori && kategori !== 'Semua kategori') {
      query += ' AND golongan = ?';
      countQuery += ' AND golongan = ?';
      queryParams.push(kategori);
    }

    if (stok_menipis === 'true') {
      query += ' AND (stok_swalayan <= stok_minimal OR stok_grosir <= stok_minimal) AND stok_gudang > 0';
      countQuery += ' AND (stok_swalayan <= stok_minimal OR stok_grosir <= stok_minimal) AND stok_gudang > 0';
    }

    if (ada_stok_gudang === 'true') {
      query += ' AND stok_gudang > 0';
      countQuery += ' AND stok_gudang > 0';
    }

    // Parameter `tipe` ('swalayan' / 'grosir') tidak lagi memfilter berdasarkan `id_supplier`
    // agar seluruh barang aktif tetap tampil pada kedua sektor POS (DEF-02 / Issue #30).
    if (tipe && !['swalayan', 'grosir'].includes(String(tipe).toLowerCase())) {
      return res.status(400).json({ message: 'Parameter tipe barang harus swalayan atau grosir' });
    }

    query += ' ORDER BY id_barang DESC LIMIT ? OFFSET ?';
    
    const [countRows] = await db.execute(countQuery, queryParams);
    const totalItems = countRows[0].total;
    const totalPages = Math.ceil(totalItems / limitNum);

    // execute limits separately because mysql2 array params might complain if numbers are mixed with strings without cast, but usually it works.
    const [barang] = await db.execute(query, [...queryParams, limitNum.toString(), offset.toString()]);
    
    res.status(200).json({
      data: barang,
      pagination: {
        currentPage: pageNum,
        totalPages,
        totalItems,
        limit: limitNum
      }
    });
  } catch (error) {
    console.error('Error fetching barang:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

// Get barang by ID
const getBarangById = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.execute('SELECT * FROM barang WHERE id_barang = ? AND is_active = 1', [id]);
    const barang = rows[0];

    if (!barang) {
      return res.status(404).json({ message: 'Barang tidak ditemukan' });
    }

    res.status(200).json(barang);
  } catch (error) {
    console.error('Error fetching barang by ID:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server internal' });
  }
};

const HTML_TAG_PATTERN = /[<>]/;

const validateBarangNumericField = (value, label, minValue = 0) => {
  if (value === undefined || value === null || value === '') return { valid: true };
  const num = Number(value);
  if (!Number.isFinite(num) || num < minValue) {
    return {
      valid: false,
      message: minValue > 0
        ? `${label} harus berupa angka minimal ${minValue}`
        : `${label} tidak boleh bernilai negatif`
    };
  }
  return { valid: true, value: num };
};

const validateBarangPayload = ({
  nama_barang,
  harga_beli,
  harga_swalayan,
  harga_grosir,
  stok_swalayan,
  stok_grosir,
  stok_minimal,
  stok_gudang,
  min_beli,
  isi_koli
}) => {
  const cleanNama = nama_barang !== undefined && nama_barang !== null ? String(nama_barang).trim() : '';
  if (!cleanNama) {
    return 'Nama barang wajib diisi';
  }
  if (HTML_TAG_PATTERN.test(cleanNama)) {
    return 'Nama barang tidak boleh mengandung tag HTML atau skrip';
  }

  const checks = [
    [harga_beli, 'Harga beli', 0],
    [harga_swalayan, 'Harga jual swalayan', 0],
    [harga_grosir, 'Harga jual grosir', 0],
    [stok_swalayan, 'Stok swalayan', 0],
    [stok_grosir, 'Stok grosir', 0],
    [stok_minimal, 'Stok minimal', 0],
    [stok_gudang, 'Stok gudang', 0],
    [min_beli, 'Minimal pembelian', 1],
    [isi_koli, 'Isi koli', 1]
  ];

  for (const [val, label, minVal] of checks) {
    const resCheck = validateBarangNumericField(val, label, minVal);
    if (!resCheck.valid) return resCheck.message;
  }

  return null;
};

// Create new barang
const createBarang = async (req, res) => {
  try {
    const { 
      barcode, 
      nama_barang, 
      golongan,
      harga_beli,
      harga_swalayan, 
      harga_grosir,
      stok_swalayan, 
      satuan_swalayan, 
      stok_grosir, 
      satuan_grosir,
      stok_minimal,
      stok_gudang,
      is_konsinyasi,
      id_supplier,
      min_beli,
      isi_koli
    } = req.body;

    // Basic & factual numeric validation
    const validationError = validateBarangPayload({
      nama_barang,
      harga_beli,
      harga_swalayan,
      harga_grosir,
      stok_swalayan,
      stok_grosir,
      stok_minimal,
      stok_gudang,
      min_beli,
      isi_koli
    });
    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    // Check for existing barcode
    if (barcode) {
      const [existingRows] = await db.execute('SELECT id_barang FROM barang WHERE barcode = ? AND id_supplier <=> ? AND is_active = 1', [barcode, id_supplier || null]);
      if (existingRows.length > 0) {
        return res.status(400).json({ message: 'Kombinasi Barcode dan Supplier sudah terdaftar' });
      }
    }

    const [result] = await db.execute(
      `INSERT INTO barang (
        nama_barang, golongan, barcode, 
        harga_beli, harga_swalayan, harga_grosir, 
        stok_swalayan, stok_grosir, stok_minimal, 
        satuan_swalayan, satuan_grosir, stok_gudang, is_konsinyasi, id_supplier, min_beli, isi_koli
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        nama_barang, golongan || null, barcode || null,
        harga_beli || 0, harga_swalayan || 0, harga_grosir || 0,
        stok_swalayan || 0, stok_grosir || 0, stok_minimal || 10,
        satuan_swalayan || null, satuan_grosir || null, stok_gudang || 0, is_konsinyasi || 0, id_supplier || null,
        min_beli || 1, isi_koli || 1
      ]
    );

    res.status(201).json({
      message: 'Barang berhasil ditambahkan',
      id_barang: result.insertId
    });
  } catch (error) {
    console.error('Error creating barang:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ message: 'Data barang duplikat. Barcode atau kombinasi supplier sudah terdaftar.' });
    }
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ message: 'Supplier yang dipilih tidak ditemukan.' });
    }
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat menyimpan data barang.' });
  }
};

// Update barang (Berfungsi seperti PATCH)
const updateBarang = async (req, res) => {
  try {
    const { id } = req.params;

    // Get existing data
    const [existing] = await db.execute('SELECT * FROM barang WHERE id_barang = ?', [id]);
    if (existing.length === 0) {
      return res.status(404).json({ message: 'Barang tidak ditemukan' });
    }
    const curr = existing[0];

    const nama_barang = req.body.nama_barang !== undefined ? req.body.nama_barang : curr.nama_barang;
    const golongan = req.body.golongan !== undefined ? req.body.golongan : curr.golongan;
    const barcode = req.body.barcode !== undefined ? req.body.barcode : curr.barcode;
    const harga_beli = req.body.harga_beli !== undefined ? req.body.harga_beli : curr.harga_beli;
    const harga_swalayan = req.body.harga_swalayan !== undefined ? req.body.harga_swalayan : curr.harga_swalayan;
    const harga_grosir = req.body.harga_grosir !== undefined ? req.body.harga_grosir : curr.harga_grosir;
    const stok_swalayan = req.body.stok_swalayan !== undefined ? req.body.stok_swalayan : curr.stok_swalayan;
    const stok_grosir = req.body.stok_grosir !== undefined ? req.body.stok_grosir : curr.stok_grosir;
    const stok_minimal = req.body.stok_minimal !== undefined ? req.body.stok_minimal : curr.stok_minimal;
    const satuan_swalayan = req.body.satuan_swalayan !== undefined ? req.body.satuan_swalayan : curr.satuan_swalayan;
    const satuan_grosir = req.body.satuan_grosir !== undefined ? req.body.satuan_grosir : curr.satuan_grosir;
    const stok_gudang = req.body.stok_gudang !== undefined ? req.body.stok_gudang : curr.stok_gudang;
    const is_konsinyasi = req.body.is_konsinyasi !== undefined ? req.body.is_konsinyasi : curr.is_konsinyasi;
    const min_beli = req.body.min_beli !== undefined ? req.body.min_beli : curr.min_beli;
    const isi_koli = req.body.isi_koli !== undefined ? req.body.isi_koli : curr.isi_koli;

    const validationError = validateBarangPayload({
      nama_barang,
      harga_beli,
      harga_swalayan,
      harga_grosir,
      stok_swalayan,
      stok_grosir,
      stok_minimal,
      stok_gudang,
      min_beli,
      isi_koli
    });
    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    const id_supplier = req.body.id_supplier !== undefined ? req.body.id_supplier : curr.id_supplier;

    // Check if new barcode clashes with another existing record
    if (barcode) {
      const [existingRows] = await db.execute('SELECT id_barang FROM barang WHERE barcode = ? AND id_supplier <=> ? AND id_barang != ? AND is_active = 1', [barcode, id_supplier || null, id]);
      if (existingRows.length > 0) {
        return res.status(400).json({ message: 'Kombinasi Barcode dan Supplier ini sudah ada' });
      }
    }

    const [result] = await db.execute(
      `UPDATE barang SET 
        nama_barang = ?, golongan = ?, barcode = ?, 
        harga_beli = ?, harga_swalayan = ?, harga_grosir = ?, 
        stok_swalayan = ?, stok_grosir = ?, stok_minimal = ?, 
        satuan_swalayan = ?, satuan_grosir = ?, stok_gudang = ?, is_konsinyasi = ?, id_supplier = ?, min_beli = ?, isi_koli = ?
       WHERE id_barang = ?`,
      [
        nama_barang, golongan || null, barcode || null,
        harga_beli || 0, harga_swalayan || 0, harga_grosir || 0,
        stok_swalayan || 0, stok_grosir || 0, stok_minimal || 10,
        satuan_swalayan || null, satuan_grosir || null, stok_gudang || 0, is_konsinyasi || 0, id_supplier || null, min_beli || 1, isi_koli || 1,
        id
      ]
    );

    res.status(200).json({ message: 'Barang berhasil diperbarui' });
  } catch (error) {
    console.error('Error updating barang:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ message: 'Data barang duplikat. Barcode atau kombinasi supplier sudah digunakan.' });
    }
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      return res.status(400).json({ message: 'Supplier yang dipilih tidak ditemukan.' });
    }
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat memperbarui data barang.' });
  }
};

// Delete barang (soft delete konsisten dengan master supplier & anggota)
const deleteBarang = async (req, res) => {
  try {
    const { id } = req.params;

    const [result] = await db.execute(
      'UPDATE barang SET is_active = 0 WHERE id_barang = ? AND is_active = 1',
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: 'Barang tidak ditemukan' });
    }

    res.status(200).json({ message: 'Barang berhasil dinonaktifkan (soft delete)' });
  } catch (error) {
    console.error('Error deleting barang:', error);
    res.status(500).json({ message: 'Gagal menonaktifkan barang.' });
  }
};

/**
 * Atomically transfer stock from stok_gudang to stok_swalayan or stok_grosir
 * and record an audit receipt in mutasi_stok.
 */
const mutasiBarang = async (req, res) => {
  const { id_barang, jumlah, tujuan, catatan = null } = req.body || {};
  const barangIdNum = Number(id_barang);
  const jumlahNum = Number(jumlah);
  const kolomTujuan = VALID_MUTASI_TUJUAN[tujuan];

  if (!Number.isInteger(barangIdNum) || barangIdNum <= 0) {
    return res.status(400).json({ message: 'ID barang tidak valid' });
  }
  if (!Number.isInteger(jumlahNum) || jumlahNum <= 0) {
    return res.status(400).json({ message: 'Jumlah mutasi harus berupa bilangan bulat lebih dari 0' });
  }
  if (!kolomTujuan) {
    return res.status(400).json({ message: 'Tujuan mutasi harus Swalayan atau Grosir' });
  }

  let connection;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    const [rows] = await connection.execute(
      `SELECT id_barang, nama_barang, barcode, stok_gudang, stok_swalayan, stok_grosir, satuan_swalayan, satuan_grosir
       FROM barang
       WHERE id_barang = ? AND is_active = 1
       FOR UPDATE`,
      [barangIdNum]
    );

    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Barang tidak ditemukan' });
    }

    const barang = rows[0];
    const stokGudangSebelum = Number(barang.stok_gudang || 0);
    const stokTujuanSebelum = Number(barang[kolomTujuan] || 0);

    if (stokGudangSebelum < jumlahNum) {
      await connection.rollback();
      return res.status(400).json({
        message: `Stok gudang tidak mencukupi untuk mutasi (tersedia: ${stokGudangSebelum})`
      });
    }

    const stokGudangSesudah = stokGudangSebelum - jumlahNum;
    const stokTujuanSesudah = stokTujuanSebelum + jumlahNum;

    await connection.execute(
      `UPDATE barang SET stok_gudang = ?, ${kolomTujuan} = ? WHERE id_barang = ?`,
      [stokGudangSesudah, stokTujuanSesudah, barangIdNum]
    );

    const kodeMutasi = generateKodeMutasi();
    const idPengguna = req.user?.id_pengguna || null;
    const catatanClean = catatan && String(catatan).trim() !== '' ? String(catatan).trim() : null;

    const insertSql = `
      INSERT INTO mutasi_stok (
        kode_mutasi, id_barang, snapshot_nama_barang, snapshot_barcode,
        id_pengguna, tujuan, jumlah,
        stok_gudang_sebelum, stok_gudang_sesudah,
        stok_tujuan_sebelum, stok_tujuan_sesudah, catatan
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const insertParams = [
      kodeMutasi,
      barangIdNum,
      barang.nama_barang,
      barang.barcode || null,
      idPengguna,
      tujuan,
      jumlahNum,
      stokGudangSebelum,
      stokGudangSesudah,
      stokTujuanSebelum,
      stokTujuanSesudah,
      catatanClean
    ];

    let insertRes;
    try {
      [insertRes] = await connection.execute(insertSql, insertParams);
    } catch (insertErr) {
      if (insertErr && insertErr.code === 'ER_NO_SUCH_TABLE') {
        await migrateMutasiStok(connection);
        [insertRes] = await connection.execute(insertSql, insertParams);
      } else {
        throw insertErr;
      }
    }

    await connection.commit();

    const buktiMutasi = {
      id_mutasi: insertRes.insertId,
      kode_mutasi: kodeMutasi,
      id_barang: barangIdNum,
      nama_barang: barang.nama_barang,
      barcode: barang.barcode || null,
      satuan_tujuan: tujuan === 'Swalayan' ? (barang.satuan_swalayan || 'Pcs') : (barang.satuan_grosir || 'Dus'),
      id_pengguna: idPengguna,
      nama_petugas: req.user?.nama_pengguna || req.user?.username || 'Petugas Gudang',
      tujuan,
      jumlah: jumlahNum,
      stok_gudang_sebelum: stokGudangSebelum,
      stok_gudang_sesudah: stokGudangSesudah,
      stok_tujuan_sebelum: stokTujuanSebelum,
      stok_tujuan_sesudah: stokTujuanSesudah,
      catatan: catatanClean,
      created_at: new Date().toISOString()
    };

    res.status(200).json({
      message: 'Mutasi berhasil',
      bukti_mutasi: buktiMutasi
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error('Error mutasi barang:', error);
    res.status(500).json({ message: 'Terjadi kesalahan internal' });
  } finally {
    if (connection) connection.release();
  }
};

/**
 * List recent warehouse-to-store mutation audit logs with optional filters.
 */
const getRiwayatMutasi = async (req, res) => {
  try {
    const { tujuan, search, limit } = req.query;
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));

    const where = ['1=1'];
    const params = [];

    if (tujuan && VALID_MUTASI_TUJUAN[tujuan]) {
      where.push('m.tujuan = ?');
      params.push(tujuan);
    }
    if (search && String(search).trim() !== '') {
      const term = `%${String(search).trim()}%`;
      where.push('(m.snapshot_nama_barang LIKE ? OR m.snapshot_barcode LIKE ? OR m.kode_mutasi LIKE ?)');
      params.push(term, term, term);
    }

    const [rows] = await db.execute(
      `SELECT m.*,
              COALESCE(p.nama_pengguna, p.username, 'Petugas Gudang') AS nama_petugas,
              b.satuan_swalayan, b.satuan_grosir
       FROM mutasi_stok m
       LEFT JOIN pengguna p ON m.id_pengguna = p.id_pengguna
       LEFT JOIN barang b ON m.id_barang = b.id_barang
       WHERE ${where.join(' AND ')}
       ORDER BY m.created_at DESC, m.id_mutasi DESC
       LIMIT ?`,
      [...params, limitNum.toString()]
    );

    const data = rows.map((r) => ({
      ...r,
      nama_barang: r.snapshot_nama_barang,
      barcode: r.snapshot_barcode,
      satuan_tujuan: r.tujuan === 'Swalayan' ? (r.satuan_swalayan || 'Pcs') : (r.satuan_grosir || 'Dus')
    }));

    res.status(200).json({ data });
  } catch (error) {
    if (error && error.code === 'ER_NO_SUCH_TABLE') {
      return res.status(200).json({ data: [] });
    }
    console.error('Error fetching riwayat mutasi:', error);
    res.status(500).json({ message: 'Terjadi kesalahan internal' });
  }
};

/**
 * Retrieve a single stock mutation receipt (bukti mutasi) by ID.
 */
const getMutasiById = async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await db.execute(
      `SELECT m.*,
              COALESCE(p.nama_pengguna, p.username, 'Petugas Gudang') AS nama_petugas,
              b.satuan_swalayan, b.satuan_grosir
       FROM mutasi_stok m
       LEFT JOIN pengguna p ON m.id_pengguna = p.id_pengguna
       LEFT JOIN barang b ON m.id_barang = b.id_barang
       WHERE m.id_mutasi = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Bukti mutasi tidak ditemukan' });
    }

    const r = rows[0];
    res.status(200).json({
      ...r,
      nama_barang: r.snapshot_nama_barang,
      barcode: r.snapshot_barcode,
      satuan_tujuan: r.tujuan === 'Swalayan' ? (r.satuan_swalayan || 'Pcs') : (r.satuan_grosir || 'Dus')
    });
  } catch (error) {
    console.error('Error fetching mutasi by ID:', error);
    res.status(500).json({ message: 'Terjadi kesalahan internal' });
  }
};

const getBarangBelumDiset = async (req, res) => {
  try {
    // Barang yang ada di gudang tapi belum diset harga swalayan atau barcode
    const [rows] = await db.execute('SELECT * FROM barang WHERE stok_gudang > 0 AND (harga_swalayan = 0 OR barcode IS NULL)');
    res.status(200).json(rows);
  } catch (error) {
    console.error('Error fetching barang belum diset:', error);
    res.status(500).json({ message: 'Terjadi kesalahan internal' });
  }
};
const getRiwayatPembelianBarang = async (req, res) => {
  try {
    const { id } = req.params;
    
    // Check if barang exists
    const [barangRows] = await db.execute('SELECT nama_barang FROM barang WHERE id_barang = ?', [id]);
    if (barangRows.length === 0) {
      return res.status(404).json({ message: 'Barang tidak ditemukan' });
    }

    const query = `
      SELECT 
        p.waktu_pembelian, 
        s.nama_supplier, 
        dp.harga_satuan, 
        dp.jumlah 
      FROM detail_pembelian dp
      JOIN pembelian p ON dp.id_pembelian = p.id_pembelian
      JOIN supplier s ON p.id_supplier = s.id_supplier
      WHERE dp.id_barang = ?
      ORDER BY p.waktu_pembelian DESC
    `;
    const [riwayat] = await db.execute(query, [id]);
    
    res.status(200).json(riwayat);
  } catch (error) {
    console.error('Error fetching riwayat barang:', error);
    res.status(500).json({ message: 'Terjadi kesalahan internal' });
  }
};

/**
 * Retrieve active items whose warehouse/retail/wholesale stock is at or below stok_minimal.
 */
const getPeringatanStok = async (req, res) => {
  try {
    const rawLokasi = req.query?.lokasi ? String(req.query.lokasi).trim() : '';
    if (rawLokasi && !VALID_LOKASI_STOK[rawLokasi]) {
      return res.status(400).json({ message: 'Filter lokasi harus Gudang, Swalayan, atau Grosir' });
    }

    let whereStockClause = '(stok_gudang <= stok_minimal OR stok_swalayan <= stok_minimal OR stok_grosir <= stok_minimal)';
    if (rawLokasi) {
      const col = VALID_LOKASI_STOK[rawLokasi];
      whereStockClause = `${col} <= stok_minimal`;
    }

    const [rows] = await db.execute(
      `SELECT id_barang, nama_barang, barcode, golongan,
              stok_gudang, stok_swalayan, stok_grosir, stok_minimal,
              satuan_swalayan, satuan_grosir
       FROM barang
       WHERE is_active = 1 AND ${whereStockClause}
       ORDER BY LEAST(stok_gudang, stok_swalayan, stok_grosir) ASC, nama_barang ASC`
    );

    const data = rows.map((row) => {
      const min = Number(row.stok_minimal || 0);
      const lokasiMenipis = [];
      if (Number(row.stok_gudang) <= min) lokasiMenipis.push('Gudang');
      if (Number(row.stok_swalayan) <= min) lokasiMenipis.push('Swalayan');
      if (Number(row.stok_grosir) <= min) lokasiMenipis.push('Grosir');
      const isHabis = Number(row.stok_gudang) <= 0 || Number(row.stok_swalayan) <= 0 || Number(row.stok_grosir) <= 0;
      return {
        ...row,
        lokasi_menipis: lokasiMenipis,
        status_peringatan: isHabis ? 'Habis' : 'Menipis'
      };
    });

    res.status(200).json({
      total_peringatan: data.length,
      lokasi: rawLokasi || 'Semua',
      data
    });
  } catch (error) {
    console.error('Error fetching peringatan stok:', error);
    res.status(500).json({ message: 'Terjadi kesalahan internal' });
  }
};

/**
 * Retrieve Stock Opname and damaged/expired stock write-off history.
 */
const getRiwayatPenyesuaianStok = async (req, res) => {
  try {
    const rawJenis = req.query?.jenis ? String(req.query.jenis).trim() : '';
    const rawLokasi = req.query?.lokasi ? String(req.query.lokasi).trim() : '';
    const parsedLimit = parseInt(req.query?.limit, 10);
    const limit = Number.isInteger(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 200) : 50;

    if (rawJenis && !VALID_PENYESUAIAN_JENIS.includes(rawJenis)) {
      return res.status(400).json({ message: 'Filter jenis penyesuaian tidak valid' });
    }
    if (rawLokasi && !VALID_LOKASI_STOK[rawLokasi]) {
      return res.status(400).json({ message: 'Filter lokasi harus Gudang, Swalayan, atau Grosir' });
    }

    let sql = `
      SELECT ps.*,
             COALESCE(p.nama_pengguna, p.username, 'Petugas Gudang') AS nama_petugas
      FROM penyesuaian_stok ps
      LEFT JOIN pengguna p ON ps.id_pengguna = p.id_pengguna
      WHERE 1=1
    `;
    const params = [];
    if (rawJenis) {
      sql += ' AND ps.jenis_penyesuaian = ?';
      params.push(rawJenis);
    }
    if (rawLokasi) {
      sql += ' AND ps.lokasi = ?';
      params.push(rawLokasi);
    }
    sql += ' ORDER BY ps.created_at DESC, ps.id_penyesuaian DESC LIMIT ?';
    params.push(limit);

    let rows;
    try {
      [rows] = await db.execute(sql, params);
    } catch (err) {
      if (err && err.code === 'ER_NO_SUCH_TABLE') {
        await migrateSchemaSync();
        [rows] = await db.execute(sql, params);
      } else {
        throw err;
      }
    }

    res.status(200).json({
      total: rows.length,
      data: rows
    });
  } catch (error) {
    console.error('Error fetching riwayat penyesuaian stok:', error);
    res.status(500).json({ message: 'Terjadi kesalahan internal' });
  }
};

/**
 * Record physical Stock Opname count and atomically synchronize target location stock.
 */
const createStockOpname = async (req, res) => {
  const { id_barang, lokasi, stok_fisik, alasan } = req.body || {};
  const barangId = Number(id_barang);
  const cleanLokasi = lokasi ? String(lokasi).trim() : '';
  const stokFisik = Number(stok_fisik);
  const cleanAlasan = alasan !== undefined && alasan !== null ? String(alasan).trim() : '';

  if (!Number.isInteger(barangId) || barangId <= 0) {
    return res.status(400).json({ message: 'ID barang wajib berupa bilangan bulat positif' });
  }
  const targetCol = VALID_LOKASI_STOK[cleanLokasi];
  if (!targetCol) {
    return res.status(400).json({ message: 'Lokasi stok wajib Gudang, Swalayan, atau Grosir' });
  }
  if (stok_fisik === '' || stok_fisik === null || stok_fisik === undefined || !Number.isInteger(stokFisik) || stokFisik < 0) {
    return res.status(400).json({ message: 'Stok fisik harus berupa bilangan bulat >= 0' });
  }
  if (!cleanAlasan) {
    return res.status(400).json({ message: 'Alasan atau catatan Stock Opname wajib diisi' });
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      'SELECT id_barang, nama_barang, barcode, stok_gudang, stok_swalayan, stok_grosir FROM barang WHERE id_barang = ? AND is_active = 1 FOR UPDATE',
      [barangId]
    );
    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Barang tidak ditemukan atau sudah tidak aktif' });
    }

    const item = rows[0];
    const stokSistem = Number(item[targetCol] || 0);
    const selisih = stokFisik - stokSistem;
    const kodePenyesuaian = generateKodePenyesuaian('OPN');
    const idPengguna = req.user?.id_pengguna || null;

    await connection.query(
      `UPDATE barang SET ${targetCol} = ? WHERE id_barang = ?`,
      [stokFisik, barangId]
    );

    const insertSql = `
      INSERT INTO penyesuaian_stok
        (kode_penyesuaian, jenis_penyesuaian, id_barang, snapshot_nama_barang, snapshot_barcode, lokasi, stok_sistem, stok_fisik, selisih, tanggal_kedaluwarsa, alasan, id_pengguna)
      VALUES (?, 'Stock Opname', ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
    `;
    const insertParams = [
      kodePenyesuaian,
      barangId,
      item.nama_barang,
      item.barcode || null,
      cleanLokasi,
      stokSistem,
      stokFisik,
      selisih,
      cleanAlasan,
      idPengguna
    ];

    let insertResult;
    try {
      [insertResult] = await connection.query(insertSql, insertParams);
    } catch (err) {
      if (err && err.code === 'ER_NO_SUCH_TABLE') {
        await migrateSchemaSync(connection);
        [insertResult] = await connection.query(insertSql, insertParams);
      } else {
        throw err;
      }
    }

    await connection.commit();
    res.status(201).json({
      message: `Stock Opname ${item.nama_barang} (${cleanLokasi}) berhasil disimpan dengan selisih ${selisih >= 0 ? `+${selisih}` : selisih}.`,
      data: {
        id_penyesuaian: insertResult.insertId,
        kode_penyesuaian: kodePenyesuaian,
        jenis_penyesuaian: 'Stock Opname',
        id_barang: barangId,
        nama_barang: item.nama_barang,
        barcode: item.barcode || null,
        lokasi: cleanLokasi,
        stok_sistem: stokSistem,
        stok_fisik: stokFisik,
        selisih,
        alasan: cleanAlasan
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error in createStockOpname:', error);
    res.status(500).json({ message: 'Gagal menyimpan hasil Stock Opname' });
  } finally {
    connection.release();
  }
};

/**
 * Record damaged or expired goods write-off and atomically deduct stock.
 */
const catatBarangRusak = async (req, res) => {
  const { id_barang, lokasi, jumlah, jenis = 'Barang Rusak', alasan, tanggal_kedaluwarsa = null } = req.body || {};
  const barangId = Number(id_barang);
  const cleanLokasi = lokasi ? String(lokasi).trim() : '';
  const jumlahNum = Number(jumlah);
  const cleanJenis = jenis ? String(jenis).trim() : 'Barang Rusak';
  const cleanAlasan = alasan !== undefined && alasan !== null ? String(alasan).trim() : '';
  const cleanExpDate = tanggal_kedaluwarsa && String(tanggal_kedaluwarsa).trim() !== ''
    ? String(tanggal_kedaluwarsa).trim()
    : null;

  if (!Number.isInteger(barangId) || barangId <= 0) {
    return res.status(400).json({ message: 'ID barang wajib berupa bilangan bulat positif' });
  }
  const targetCol = VALID_LOKASI_STOK[cleanLokasi];
  if (!targetCol) {
    return res.status(400).json({ message: 'Lokasi stok wajib Gudang, Swalayan, atau Grosir' });
  }
  if (!Number.isInteger(jumlahNum) || jumlahNum <= 0) {
    return res.status(400).json({ message: 'Jumlah barang rusak/kedaluwarsa harus berupa bilangan bulat lebih dari 0' });
  }
  if (!VALID_RUSAK_JENIS.includes(cleanJenis)) {
    return res.status(400).json({ message: 'Jenis penghapusan harus Barang Rusak atau Kedaluwarsa' });
  }
  if (!cleanAlasan) {
    return res.status(400).json({ message: 'Alasan pencatatan barang rusak/kedaluwarsa wajib diisi' });
  }
  if (cleanExpDate !== null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanExpDate) || Number.isNaN(new Date(`${cleanExpDate}T00:00:00Z`).getTime())) {
      return res.status(400).json({ message: 'Format tanggal kedaluwarsa harus YYYY-MM-DD' });
    }
  }

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      'SELECT id_barang, nama_barang, barcode, stok_gudang, stok_swalayan, stok_grosir FROM barang WHERE id_barang = ? AND is_active = 1 FOR UPDATE',
      [barangId]
    );
    if (rows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Barang tidak ditemukan atau sudah tidak aktif' });
    }

    const item = rows[0];
    const stokSistem = Number(item[targetCol] || 0);
    if (stokSistem < jumlahNum) {
      await connection.rollback();
      return res.status(400).json({
        message: `Stok ${cleanLokasi} saat ini (${stokSistem}) tidak mencukupi untuk penghapusan ${jumlahNum} unit.`
      });
    }

    const stokFisik = stokSistem - jumlahNum;
    const selisih = -jumlahNum;
    const prefix = cleanJenis === 'Kedaluwarsa' ? 'KDL' : 'RSK';
    const kodePenyesuaian = generateKodePenyesuaian(prefix);
    const idPengguna = req.user?.id_pengguna || null;

    await connection.query(
      `UPDATE barang SET ${targetCol} = ? WHERE id_barang = ?`,
      [stokFisik, barangId]
    );

    const insertSql = `
      INSERT INTO penyesuaian_stok
        (kode_penyesuaian, jenis_penyesuaian, id_barang, snapshot_nama_barang, snapshot_barcode, lokasi, stok_sistem, stok_fisik, selisih, tanggal_kedaluwarsa, alasan, id_pengguna)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `;
    const insertParams = [
      kodePenyesuaian,
      cleanJenis,
      barangId,
      item.nama_barang,
      item.barcode || null,
      cleanLokasi,
      stokSistem,
      stokFisik,
      selisih,
      cleanExpDate,
      cleanAlasan,
      idPengguna
    ];

    let insertResult;
    try {
      [insertResult] = await connection.query(insertSql, insertParams);
    } catch (err) {
      if (err && err.code === 'ER_NO_SUCH_TABLE') {
        await migrateSchemaSync(connection);
        [insertResult] = await connection.query(insertSql, insertParams);
      } else {
        throw err;
      }
    }

    await connection.commit();
    res.status(201).json({
      message: `${cleanJenis} sebanyak ${jumlahNum} unit untuk ${item.nama_barang} (${cleanLokasi}) berhasil dicatat.`,
      data: {
        id_penyesuaian: insertResult.insertId,
        kode_penyesuaian: kodePenyesuaian,
        jenis_penyesuaian: cleanJenis,
        id_barang: barangId,
        nama_barang: item.nama_barang,
        barcode: item.barcode || null,
        lokasi: cleanLokasi,
        stok_sistem: stokSistem,
        stok_fisik: stokFisik,
        selisih,
        tanggal_kedaluwarsa: cleanExpDate,
        alasan: cleanAlasan
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error in catatBarangRusak:', error);
    res.status(500).json({ message: 'Gagal mencatat barang rusak/kedaluwarsa' });
  } finally {
    connection.release();
  }
};

module.exports = {
  getAllBarang,
  getBarangById,
  createBarang,
  updateBarang,
  deleteBarang,
  mutasiBarang,
  getRiwayatMutasi,
  getMutasiById,
  getBarangBelumDiset,
  getRiwayatPembelianBarang,
  getPeringatanStok,
  getRiwayatPenyesuaianStok,
  createStockOpname,
  catatBarangRusak
};
