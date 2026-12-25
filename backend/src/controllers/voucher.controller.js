const pool = require('../config/db');
const { migrateSchemaSync } = require('../../migrations/migration_schema_sync');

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
