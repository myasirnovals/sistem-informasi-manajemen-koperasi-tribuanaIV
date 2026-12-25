const db = require('../config/db');

exports.getAllSuppliers = async (req, res) => {
  try {
    const { page, limit, search } = req.query;

    // Fallback if no pagination provided
    if (!page && !limit && !search) {
      const [results] = await db.execute('SELECT * FROM supplier WHERE is_active = 1 ORDER BY nama_supplier ASC');
      return res.json(results);
    }

    const pageNum = parseInt(page) || 1;
    const limitNum = parseInt(limit) || 30;
    const offset = (pageNum - 1) * limitNum;

    let query = 'SELECT * FROM supplier WHERE is_active = 1';
    let countQuery = 'SELECT COUNT(*) as total FROM supplier WHERE is_active = 1';
    const queryParams = [];

    if (search) {
      query += ' AND nama_supplier LIKE ?';
      countQuery += ' AND nama_supplier LIKE ?';
      queryParams.push(`%${search}%`);
    }

    query += ' ORDER BY nama_supplier ASC LIMIT ? OFFSET ?';
    
    const [countRows] = await db.execute(countQuery, queryParams);
    const totalItems = countRows[0].total;
    const totalPages = Math.ceil(totalItems / limitNum);

    const [results] = await db.execute(query, [...queryParams, limitNum.toString(), offset.toString()]);
    
    res.json({
      data: results,
      pagination: {
        currentPage: pageNum,
        totalPages,
        totalItems,
        limit: limitNum
      }
    });
  } catch (error) {
    console.error('Error fetching suppliers:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat mengambil data supplier.' });
  }
};

exports.getSupplierById = async (req, res) => {
  try {
    const { id } = req.params;
    const [results] = await db.execute('SELECT * FROM supplier WHERE id_supplier = ?', [id]);
    if (results.length === 0) return res.status(404).json({ message: 'Supplier tidak ditemukan' });
    res.json(results[0]);
  } catch (error) {
    console.error('Error fetching supplier by id:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat mengambil detail supplier.' });
  }
};

const HTML_TAG_PATTERN = /[<>]/;
const ALLOWED_KONTAK_CHARS = /^[0-9\s\-()]+$/;
const DOMESTIC_PHONE_REGEX = /^0[0-9]{9,12}$/;

const validateSupplierPayload = ({ nama_supplier, kontak, alamat }) => {
  const cleanNama = nama_supplier !== undefined && nama_supplier !== null ? String(nama_supplier).trim() : '';
  if (!cleanNama) {
    return { error: 'Nama supplier wajib diisi' };
  }
  if (cleanNama.length > 150) {
    return { error: 'Nama supplier maksimal 150 karakter' };
  }
  if (HTML_TAG_PATTERN.test(cleanNama)) {
    return { error: 'Nama supplier tidak boleh mengandung tag HTML atau skrip' };
  }

  let cleanKontak = null;
  if (kontak !== undefined && kontak !== null && String(kontak).trim() !== '') {
    cleanKontak = String(kontak).trim();
    if (HTML_TAG_PATTERN.test(cleanKontak)) {
      return { error: 'Kontak supplier tidak boleh mengandung tag HTML atau skrip' };
    }
    if (!ALLOWED_KONTAK_CHARS.test(cleanKontak)) {
      return { error: 'Nomor telepon supplier hanya boleh berisi angka, spasi, atau tanda hubung' };
    }
    const normalizedDigits = cleanKontak.replace(/[\s\-()]/g, '');
    if (!DOMESTIC_PHONE_REGEX.test(normalizedDigits)) {
      return { error: 'Nomor telepon supplier harus format domestik Indonesia (10-13 digit diawali angka 0)' };
    }
  }

  let cleanAlamat = null;
  if (alamat !== undefined && alamat !== null && String(alamat).trim() !== '') {
    cleanAlamat = String(alamat).trim();
    if (HTML_TAG_PATTERN.test(cleanAlamat)) {
      return { error: 'Alamat supplier tidak boleh mengandung tag HTML atau skrip' };
    }
    if (cleanAlamat.length > 500) {
      return { error: 'Alamat supplier maksimal 500 karakter' };
    }
  }

  return { nama_supplier: cleanNama, kontak: cleanKontak, alamat: cleanAlamat };
};

exports.createSupplier = async (req, res) => {
  try {
    const validated = validateSupplierPayload(req.body || {});
    if (validated.error) return res.status(400).json({ message: validated.error });

    const [result] = await db.execute(
      'INSERT INTO supplier (nama_supplier, kontak, alamat, is_active) VALUES (?, ?, ?, 1)',
      [validated.nama_supplier, validated.kontak, validated.alamat]
    );
    res.status(201).json({ id: result.insertId, message: 'Supplier berhasil ditambahkan' });
  } catch (error) {
    console.error('Error creating supplier:', error);
    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ message: 'Data supplier sudah terdaftar.' });
    }
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat menambahkan supplier.' });
  }
};

exports.updateSupplier = async (req, res) => {
  try {
    const { id } = req.params;
    const { is_active } = req.body || {};
    const validated = validateSupplierPayload(req.body || {});
    if (validated.error) return res.status(400).json({ message: validated.error });

    const [result] = await db.execute(
      'UPDATE supplier SET nama_supplier = ?, kontak = ?, alamat = ?, is_active = ? WHERE id_supplier = ?',
      [validated.nama_supplier, validated.kontak, validated.alamat, is_active !== undefined ? is_active : 1, id]
    );
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Supplier tidak ditemukan' });
    res.json({ message: 'Supplier berhasil diupdate' });
  } catch (error) {
    console.error('Error updating supplier:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat memperbarui data supplier.' });
  }
};

exports.deleteSupplier = async (req, res) => {
  try {
    const { id } = req.params;
    const [result] = await db.execute('UPDATE supplier SET is_active = 0 WHERE id_supplier = ?', [id]);
    if (result.affectedRows === 0) return res.status(404).json({ message: 'Supplier tidak ditemukan' });
    res.json({ message: 'Supplier berhasil dinonaktifkan (soft delete)' });
  } catch (error) {
    console.error('Error deleting supplier:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat menghapus supplier.' });
  }
};

exports.getRiwayatBarangSupplier = async (req, res) => {
  try {
    const { id } = req.params;
    const [results] = await db.execute(`
      SELECT DISTINCT dp.id_barang 
      FROM detail_pembelian dp 
      JOIN pembelian p ON dp.id_pembelian = p.id_pembelian 
      WHERE p.id_supplier = ? AND dp.id_barang IS NOT NULL
    `, [id]);
    const ids = results.map(r => r.id_barang);
    res.json(ids);
  } catch (error) {
    console.error('Error fetching riwayat barang supplier:', error);
    res.status(500).json({ message: 'Terjadi kesalahan pada server saat mengambil riwayat barang supplier.' });
  }
};

