const crypto = require('crypto');
const pool = require('../config/db');
const { migrateSchemaSync } = require('../../migrations/migration_schema_sync');

const NAMA_BULAN_LOKET = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
];

const generateKodeKlaim = () => {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `KLM-${y}${m}${d}-${suffix}`;
};

const resolveLoketYear = (rawTahun) => {
  if (rawTahun === undefined || rawTahun === null || rawTahun === '') {
    return { valid: true, tahun: new Date().getFullYear() };
  }
  const tahunNum = Number(rawTahun);
  if (!Number.isInteger(tahunNum) || tahunNum < 2000 || tahunNum > 2100) {
    return { valid: false, message: 'Parameter tahun harus berupa angka bulat antara 2000 sampai 2100' };
  }
  return { valid: true, tahun: tahunNum };
};

let voucherSchemaChecked = false;

const ensureVoucherReady = async (connection) => {
  if (!voucherSchemaChecked) {
    try {
      const [settings] = await connection.query('SELECT id FROM pengaturan_voucher LIMIT 1');
      if (settings.length === 0) {
        await connection.query(
          "INSERT INTO pengaturan_voucher (tanggal_distribusi, nominal_voucher, is_otomatis) VALUES (1, 100000, 'aktif')"
        );
      }
      voucherSchemaChecked = true;
    } catch (err) {
      if (err && (err.code === 'ER_NO_SUCH_TABLE' || err.code === 'ER_BAD_FIELD_ERROR')) {
        await migrateSchemaSync(connection);
        const [settings] = await connection.query('SELECT id FROM pengaturan_voucher LIMIT 1');
        if (settings.length === 0) {
          await connection.query(
            "INSERT INTO pengaturan_voucher (tanggal_distribusi, nominal_voucher, is_otomatis) VALUES (1, 100000, 'aktif')"
          );
        }
        voucherSchemaChecked = true;
      } else {
        throw err;
      }
    }
  }
};

const formatPeriodeVoucher = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const periodeKey = `${year}-${month}`;
  const namaBulan = date.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  const formattedBulan = namaBulan.charAt(0).toUpperCase() + namaBulan.slice(1);
  return { periodeKey, formattedBulan };
};

/**
 * Execute transactional monthly voucher distribution guarded by row locks and unique period key.
 */
const executeVoucherDistribution = async (connection, { metode = 'Manual', eksekutorName = 'Sistem', now = new Date() }) => {
  await connection.beginTransaction();
  try {
    const [settings] = await connection.query('SELECT * FROM pengaturan_voucher LIMIT 1 FOR UPDATE');
    const setting = settings[0] || { nominal_voucher: 100000, terakhir_distribusi: null };
    const nominal = parseFloat(setting.nominal_voucher || 100000);
    const { periodeKey, formattedBulan } = formatPeriodeVoucher(now);

    const lastDist = setting.terakhir_distribusi ? new Date(setting.terakhir_distribusi) : null;
    const sameMonthSetting =
      lastDist &&
      lastDist.getMonth() === now.getMonth() &&
      lastDist.getFullYear() === now.getFullYear();

    const [existingPeriodLogs] = await connection.query(
      'SELECT id_log FROM log_distribusi_voucher WHERE periode_key = ? LIMIT 1',
      [periodeKey]
    );

    if (sameMonthSetting || existingPeriodLogs.length > 0) {
      await connection.rollback();
      return {
        status: 'already_distributed',
        periodeKey,
        formattedBulan
      };
    }

    const [activeAnggota] = await connection.query(
      'SELECT COUNT(*) as count FROM anggota WHERE is_active = 1 FOR UPDATE'
    );
    const totalPenerima = Number(activeAnggota[0]?.count || 0);

    if (totalPenerima === 0) {
      await connection.rollback();
      return { status: 'no_active_members' };
    }

    await connection.query(
      'UPDATE anggota SET saldo_voucher = saldo_voucher + ? WHERE is_active = 1',
      [nominal]
    );

    const totalNominalDistribusi = totalPenerima * nominal;
    await connection.query(
      `INSERT INTO log_distribusi_voucher (tanggal_distribusi, bulan_tahun, periode_key, jumlah_penerima, total_nominal, metode, eksekutor)
       VALUES (NOW(), ?, ?, ?, ?, ?, ?)`,
      [formattedBulan, periodeKey, totalPenerima, totalNominalDistribusi, metode, eksekutorName]
    );

    await connection.query('UPDATE pengaturan_voucher SET terakhir_distribusi = CURDATE() WHERE id = 1');
    await connection.commit();

    return {
      status: 'distributed',
      nominal,
      totalPenerima,
      totalNominalDistribusi,
      periodeKey,
      formattedBulan
    };
  } catch (err) {
    await connection.rollback();
    if (err && err.code === 'ER_DUP_ENTRY') {
      const { periodeKey, formattedBulan } = formatPeriodeVoucher(now);
      return { status: 'already_distributed', periodeKey, formattedBulan };
    }
    throw err;
  }
};

// GET /api/voucher/pengaturan
exports.getPengaturanVoucher = async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await ensureVoucherReady(connection);

    const [settings] = await connection.query('SELECT * FROM pengaturan_voucher LIMIT 1');
    const [stats] = await connection.query(`
      SELECT 
        COUNT(*) as total_anggota,
        COALESCE(SUM(saldo_voucher), 0) as total_saldo_voucher
      FROM anggota 
      WHERE is_active = 1
    `);

    res.json({
      pengaturan: settings[0] || { tanggal_distribusi: 1, nominal_voucher: 100000, is_otomatis: 'aktif' },
      statistik: {
        total_anggota: stats[0].total_anggota || 0,
        total_saldo_voucher: parseFloat(stats[0].total_saldo_voucher || 0)
      }
    });
  } catch (error) {
    console.error('Error in getPengaturanVoucher:', error);
    res.status(500).json({ message: 'Gagal mengambil pengaturan voucher' });
  } finally {
    connection.release();
  }
};

// PUT /api/voucher/pengaturan
exports.updatePengaturanVoucher = async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await ensureVoucherReady(connection);

    let { tanggal_distribusi, nominal_voucher, is_otomatis } = req.body;
    tanggal_distribusi = parseInt(tanggal_distribusi, 10) || 1;
    if (tanggal_distribusi < 1) tanggal_distribusi = 1;
    if (tanggal_distribusi > 28) tanggal_distribusi = 28;

    const rawNominal = nominal_voucher === undefined || nominal_voucher === null || nominal_voucher === ''
      ? 100000
      : Number(nominal_voucher);
    if (!Number.isFinite(rawNominal) || rawNominal <= 0) {
      return res.status(400).json({ message: 'Nominal voucher harus lebih besar dari 0' });
    }

    is_otomatis = is_otomatis === 'nonaktif' ? 'nonaktif' : 'aktif';

    await connection.query(
      `UPDATE pengaturan_voucher 
       SET tanggal_distribusi = ?, nominal_voucher = ?, is_otomatis = ?
       WHERE id = 1`,
      [tanggal_distribusi, rawNominal, is_otomatis]
    );

    res.json({ message: 'Pengaturan distribusi voucher berhasil diperbarui' });
  } catch (error) {
    console.error('Error in updatePengaturanVoucher:', error);
    res.status(500).json({ message: 'Gagal mengedit pengaturan voucher' });
  } finally {
    connection.release();
  }
};

// GET /api/voucher/riwayat
exports.getRiwayatDistribusi = async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await ensureVoucherReady(connection);
    const [rows] = await connection.query('SELECT * FROM log_distribusi_voucher ORDER BY tanggal_distribusi DESC LIMIT 50');
    res.json({ data: rows });
  } catch (error) {
    console.error('Error in getRiwayatDistribusi:', error);
    res.status(500).json({ message: 'Gagal mengambil riwayat distribusi voucher' });
  } finally {
    connection.release();
  }
};

// POST /api/voucher/distribusi
exports.distribusiVoucher = async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await ensureVoucherReady(connection);

    const eksekutorName = req.user?.nama_pengguna || req.user?.username || 'Admin';
    const metode = req.body?.metode || 'Manual';
    const result = await executeVoucherDistribution(connection, { metode, eksekutorName });

    if (result.status === 'already_distributed') {
      return res.status(400).json({
        message: `Voucher periode ${result.formattedBulan} sudah pernah didistribusikan.`
      });
    }

    if (result.status === 'no_active_members') {
      return res.status(400).json({ message: 'Tidak ada anggota aktif untuk dibagikan voucher.' });
    }

    res.status(200).json({
      message: `Voucher bulanan (Rp ${new Intl.NumberFormat('id-ID').format(result.nominal)}) berhasil didistribusikan ke ${result.totalPenerima} anggota aktif.`,
      summary: {
        penerima: result.totalPenerima,
        nominalPerPenerima: result.nominal,
        totalDistributed: result.totalNominalDistribusi
      }
    });
  } catch (error) {
    console.error('Error in distribusiVoucher:', error);
    res.status(500).json({ message: 'Gagal mendistribusikan voucher' });
  } finally {
    connection.release();
  }
};

// Cron / Scheduled helper
exports.cekDistribusiOtomatisHarian = async () => {
  let connection;
  try {
    connection = await pool.getConnection();
    await ensureVoucherReady(connection);

    const [settings] = await connection.query('SELECT * FROM pengaturan_voucher LIMIT 1');
    if (!settings[0] || settings[0].is_otomatis !== 'aktif') return;

    const today = new Date();
    const currentDay = today.getDate();
    const targetDay = settings[0].tanggal_distribusi || 1;

    if (currentDay === targetDay) {
      const result = await executeVoucherDistribution(connection, {
        metode: 'Otomatis',
        eksekutorName: 'Sistem Otomatis',
        now: today
      });
      if (result.status === 'distributed') {
        console.log(`[VOUCHER AUTO-CRON] Distribusi otomatis berhasil untuk ${result.totalPenerima} anggota.`);
      }
    }
  } catch (err) {
    console.error('[VOUCHER AUTO-CRON] Error checking auto distribution:', err);
  } finally {
    if (connection) connection.release();
  }
};

// GET /api/voucher/cron (Vercel Cron endpoint, protected by CRON_SECRET)
exports.triggerAutoDistributionCron = async (req, res) => {
  const configuredSecret = String(process.env.CRON_SECRET || '').trim();
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

  if (configuredSecret || isProduction) {
    const authHeader = String(req.headers['authorization'] || '');
    if (!configuredSecret || authHeader !== `Bearer ${configuredSecret}`) {
      return res.status(401).json({ message: 'Unauthorized cron invocation' });
    }
  }

  try {
    await exports.cekDistribusiOtomatisHarian();
    return res.status(200).json({
      status: 'ok',
      message: 'Pemeriksaan distribusi voucher otomatis selesai dijalankan',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[VOUCHER CRON ENDPOINT] Error:', error);
    return res.status(500).json({ message: 'Gagal menjalankan pemeriksaan distribusi voucher otomatis' });
  }
};

// GET /api/voucher/loket?tahun=YYYY&search=
exports.getAllLoketAnggota = async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await ensureVoucherReady(connection);

    const yearCheck = resolveLoketYear(req.query?.tahun);
    if (!yearCheck.valid) {
      return res.status(400).json({ message: yearCheck.message });
    }
    const { tahun } = yearCheck;
    const search = req.query?.search ? String(req.query.search).trim() : '';

    const [settings] = await connection.query('SELECT nominal_voucher FROM pengaturan_voucher LIMIT 1');
    const nominalPerBulan = settings[0] ? parseFloat(settings[0].nominal_voucher || 100000) : 100000;

    let query = `
      SELECT
        a.nrp,
        a.nama,
        a.pangkat,
        a.jenis_anggota,
        CAST(a.saldo_voucher AS DECIMAL(15,2)) AS saldo_voucher,
        COUNT(k.id_klaim) AS jumlah_bulan_diambil,
        COALESCE(SUM(k.nominal), 0) AS total_nominal_diambil,
        MAX(k.waktu_klaim) AS terakhir_klaim
      FROM anggota a
      LEFT JOIN klaim_voucher_bulanan k ON a.nrp = k.nrp AND k.tahun = ?
      WHERE a.is_active = 1
    `;
    const params = [tahun];

    if (search) {
      query += ' AND (a.nrp LIKE ? OR a.nama LIKE ?)';
      params.push(`%${search}%`, `%${search}%`);
    }

    query += ' GROUP BY a.nrp, a.nama, a.pangkat, a.jenis_anggota, a.saldo_voucher ORDER BY a.nama ASC';

    let rows;
    try {
      [rows] = await connection.query(query, params);
    } catch (err) {
      if (err && err.code === 'ER_NO_SUCH_TABLE') {
        await migrateSchemaSync(connection);
        [rows] = await connection.query(query, params);
      } else {
        throw err;
      }
    }

    const data = rows.map((row) => {
      const diambil = parseInt(row.jumlah_bulan_diambil || 0, 10);
      const tersimpan = Math.max(0, 12 - diambil);
      const totalDiambil = parseFloat(row.total_nominal_diambil || 0);
      return {
        nrp: row.nrp,
        nama: row.nama,
        pangkat: row.pangkat,
        jenis_anggota: row.jenis_anggota,
        saldo_voucher: parseFloat(row.saldo_voucher || 0),
        tahun,
        jumlah_bulan_diambil: diambil,
        jumlah_bulan_tersimpan: tersimpan,
        total_nominal_diambil: totalDiambil,
        total_akumulasi_tersimpan: tersimpan * nominalPerBulan,
        terakhir_klaim: row.terakhir_klaim || null
      };
    });

    res.status(200).json({
      tahun,
      nominal_per_bulan: nominalPerBulan,
      maksimal_tahunan: nominalPerBulan * 12,
      data
    });
  } catch (error) {
    console.error('Error in getAllLoketAnggota:', error);
    res.status(500).json({ message: 'Gagal memuat daftar loket pengambilan voucher anggota' });
  } finally {
    connection.release();
  }
};

// GET /api/voucher/loket/:nrp?tahun=YYYY
exports.getLoketVoucherAnggota = async (req, res) => {
  const connection = await pool.getConnection();
  try {
    await ensureVoucherReady(connection);

    const nrp = req.params?.nrp ? String(req.params.nrp).trim() : '';
    if (!nrp) {
      return res.status(400).json({ message: 'NRP anggota wajib diisi' });
    }

    const yearCheck = resolveLoketYear(req.query?.tahun);
    if (!yearCheck.valid) {
      return res.status(400).json({ message: yearCheck.message });
    }
    const { tahun } = yearCheck;

    const [anggotaRows] = await connection.query(
      'SELECT nrp, nama, pangkat, jenis_anggota, CAST(saldo_voucher AS DECIMAL(15,2)) AS saldo_voucher, is_active FROM anggota WHERE nrp = ? AND is_active = 1',
      [nrp]
    );
    if (anggotaRows.length === 0) {
      return res.status(404).json({ message: 'Anggota tidak ditemukan atau tidak aktif' });
    }
    const anggota = {
      ...anggotaRows[0],
      saldo_voucher: parseFloat(anggotaRows[0].saldo_voucher || 0)
    };

    const [settings] = await connection.query('SELECT nominal_voucher FROM pengaturan_voucher LIMIT 1');
    const nominalPerBulan = settings[0] ? parseFloat(settings[0].nominal_voucher || 100000) : 100000;

    let klaimRows;
    const klaimSql = `
      SELECT k.id_klaim, k.bulan, k.tahun, k.nominal, k.kode_klaim, k.id_petugas, k.keterangan, k.waktu_klaim,
             p.nama_pengguna AS nama_petugas, p.username AS username_petugas
      FROM klaim_voucher_bulanan k
      LEFT JOIN pengguna p ON k.id_petugas = p.id_pengguna
      WHERE k.nrp = ? AND k.tahun = ?
      ORDER BY k.bulan ASC
    `;
    try {
      [klaimRows] = await connection.query(klaimSql, [nrp, tahun]);
    } catch (err) {
      if (err && err.code === 'ER_NO_SUCH_TABLE') {
        await migrateSchemaSync(connection);
        [klaimRows] = await connection.query(klaimSql, [nrp, tahun]);
      } else {
        throw err;
      }
    }

    const klaimMap = new Map();
    for (const row of klaimRows) {
      klaimMap.set(Number(row.bulan), row);
    }

    const daftar_bulan = NAMA_BULAN_LOKET.map((namaBulan, index) => {
      const bulan = index + 1;
      const klaim = klaimMap.get(bulan);
      return {
        bulan,
        nama_bulan: namaBulan,
        status: klaim ? 'Sudah Diambil' : 'Tersimpan',
        nominal: klaim ? parseFloat(klaim.nominal || nominalPerBulan) : nominalPerBulan,
        kode_klaim: klaim ? klaim.kode_klaim : null,
        waktu_klaim: klaim ? klaim.waktu_klaim : null,
        nama_petugas: klaim ? (klaim.nama_petugas || klaim.username_petugas || 'Petugas') : null,
        keterangan: klaim ? klaim.keterangan : null
      };
    });

    const jumlahBulanDiambil = klaimRows.length;
    const totalNominalDiambil = klaimRows.reduce((acc, r) => acc + parseFloat(r.nominal || nominalPerBulan), 0);
    const jumlahBulanTersimpan = 12 - jumlahBulanDiambil;
    const totalAkumulasiTersimpan = jumlahBulanTersimpan * nominalPerBulan;

    res.status(200).json({
      anggota,
      tahun,
      nominal_per_bulan: nominalPerBulan,
      maksimal_tahunan: nominalPerBulan * 12,
      ringkasan: {
        jumlah_bulan_diambil: jumlahBulanDiambil,
        total_nominal_diambil: totalNominalDiambil,
        jumlah_bulan_tersimpan: jumlahBulanTersimpan,
        total_akumulasi_tersimpan: totalAkumulasiTersimpan,
        saldo_voucher_sistem: anggota.saldo_voucher
      },
      daftar_bulan,
      riwayat_klaim: klaimRows.map((r) => ({
        id_klaim: r.id_klaim,
        bulan: Number(r.bulan),
        nama_bulan: NAMA_BULAN_LOKET[Number(r.bulan) - 1] || `Bulan ${r.bulan}`,
        tahun: Number(r.tahun),
        nominal: parseFloat(r.nominal || nominalPerBulan),
        kode_klaim: r.kode_klaim,
        nama_petugas: r.nama_petugas || r.username_petugas || 'Petugas',
        keterangan: r.keterangan || null,
        waktu_klaim: r.waktu_klaim
      }))
    });
  } catch (error) {
    console.error('Error in getLoketVoucherAnggota:', error);
    res.status(500).json({ message: 'Gagal memuat status voucher 12 bulan anggota' });
  } finally {
    connection.release();
  }
};

// POST /api/voucher/loket/klaim
exports.klaimVoucherBulanan = async (req, res) => {
  const { nrp, tahun: rawTahun, bulan_list, keterangan = null } = req.body || {};
  const cleanNrp = nrp !== undefined && nrp !== null ? String(nrp).trim() : '';

  if (!cleanNrp) {
    return res.status(400).json({ message: 'NRP anggota wajib diisi' });
  }

  const yearCheck = resolveLoketYear(rawTahun);
  if (!yearCheck.valid) {
    return res.status(400).json({ message: yearCheck.message });
  }
  const { tahun } = yearCheck;

  if (!Array.isArray(bulan_list) || bulan_list.length === 0) {
    return res.status(400).json({ message: 'Pilih minimal 1 bulan untuk klaim voucher fisik' });
  }

  const uniqueMonths = [];
  const seen = new Set();
  for (const rawBulan of bulan_list) {
    const b = Number(rawBulan);
    if (!Number.isInteger(b) || b < 1 || b > 12) {
      return res.status(400).json({ message: 'Bulan klaim harus berupa bilangan bulat antara 1 sampai 12' });
    }
    if (!seen.has(b)) {
      seen.add(b);
      uniqueMonths.push(b);
    }
  }
  uniqueMonths.sort((a, b) => a - b);

  const connection = await pool.getConnection();
  try {
    await ensureVoucherReady(connection);
    await connection.beginTransaction();

    const [anggotaRows] = await connection.query(
      'SELECT nrp, nama, pangkat FROM anggota WHERE nrp = ? AND is_active = 1 FOR UPDATE',
      [cleanNrp]
    );
    if (anggotaRows.length === 0) {
      await connection.rollback();
      return res.status(404).json({ message: 'Anggota tidak ditemukan atau tidak aktif' });
    }

    const [settings] = await connection.query('SELECT nominal_voucher FROM pengaturan_voucher LIMIT 1');
    const nominalPerBulan = settings[0] ? parseFloat(settings[0].nominal_voucher || 100000) : 100000;

    let existingClaims;
    const checkSql = `
      SELECT bulan FROM klaim_voucher_bulanan
      WHERE nrp = ? AND tahun = ? AND bulan IN (${uniqueMonths.map(() => '?').join(', ')})
      FOR UPDATE
    `;
    try {
      [existingClaims] = await connection.query(checkSql, [cleanNrp, tahun, ...uniqueMonths]);
    } catch (err) {
      if (err && err.code === 'ER_NO_SUCH_TABLE') {
        await migrateSchemaSync(connection);
        [existingClaims] = await connection.query(checkSql, [cleanNrp, tahun, ...uniqueMonths]);
      } else {
        throw err;
      }
    }

    if (existingClaims.length > 0) {
      await connection.rollback();
      const conflictNames = existingClaims
        .map((c) => NAMA_BULAN_LOKET[Number(c.bulan) - 1] || `Bulan ${c.bulan}`)
        .join(', ');
      return res.status(400).json({
        message: `Voucher bulan ${conflictNames} (${tahun}) sudah pernah diambil sebelumnya.`
      });
    }

    const kodeKlaim = generateKodeKlaim();
    const idPetugas = req.user?.id_pengguna || null;
    const cleanKet = keterangan && String(keterangan).trim() !== '' ? String(keterangan).trim() : null;

    for (const bulan of uniqueMonths) {
      await connection.query(
        `INSERT INTO klaim_voucher_bulanan (nrp, tahun, bulan, nominal, kode_klaim, id_petugas, keterangan, waktu_klaim)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
        [cleanNrp, tahun, bulan, nominalPerBulan, kodeKlaim, idPetugas, cleanKet]
      );
    }

    await connection.commit();

    const claimedNames = uniqueMonths.map((b) => NAMA_BULAN_LOKET[b - 1]);
    res.status(201).json({
      message: `Berhasil mencatat klaim voucher ${uniqueMonths.length} bulan (${claimedNames.join(', ')}) untuk ${anggotaRows[0].nama}.`,
      data: {
        kode_klaim: kodeKlaim,
        nrp: cleanNrp,
        nama: anggotaRows[0].nama,
        tahun,
        bulan_list: uniqueMonths,
        nama_bulan_list: claimedNames,
        nominal_per_bulan: nominalPerBulan,
        total_nominal: nominalPerBulan * uniqueMonths.length
      }
    });
  } catch (error) {
    await connection.rollback();
    console.error('Error in klaimVoucherBulanan:', error);
    if (error && error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({ message: 'Sebagian bulan yang dipilih sudah diklaim sebelumnya.' });
    }
    res.status(500).json({ message: 'Gagal mencatat pengambilan voucher bulanan' });
  } finally {
    connection.release();
  }
};
