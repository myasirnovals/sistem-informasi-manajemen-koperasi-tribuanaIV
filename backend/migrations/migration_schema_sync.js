const db = require('../src/config/db');

async function columnExists(connection, tableName, columnName) {
  const [rows] = await connection.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

/**
 * Synchronize missing tables/columns/enums referenced by controllers with schema.sql.
 * @param {object} [externalConn]
 */
async function migrateSchemaSync(externalConn = null) {
  const connection = externalConn || (await db.getConnection());
  const shouldRelease = !externalConn;

  try {
    if (!(await columnExists(connection, 'barang', 'min_beli'))) {
      await connection.query("ALTER TABLE barang ADD COLUMN min_beli INT DEFAULT '1' AFTER stok_minimal");
    }
    if (!(await columnExists(connection, 'barang', 'isi_koli'))) {
      await connection.query("ALTER TABLE barang ADD COLUMN isi_koli INT DEFAULT '1' AFTER min_beli");
    }
    if (!(await columnExists(connection, 'detail_pembelian', 'jumlah_dimutasi'))) {
      await connection.query("ALTER TABLE detail_pembelian ADD COLUMN jumlah_dimutasi INT NOT NULL DEFAULT '0' AFTER jumlah");
    }
    if (!(await columnExists(connection, 'pembelian', 'catatan_gudang'))) {
      await connection.query('ALTER TABLE pembelian ADD COLUMN catatan_gudang TEXT NULL AFTER total_biaya');
    }
    if (!(await columnExists(connection, 'pembelian', 'keterangan_mutasi'))) {
      await connection.query('ALTER TABLE pembelian ADD COLUMN keterangan_mutasi TEXT NULL AFTER catatan_gudang');
    }

    if (!(await columnExists(connection, 'anggota', 'jenis_anggota'))) {
      await connection.query("ALTER TABLE anggota ADD COLUMN jenis_anggota VARCHAR(50) DEFAULT 'Militer' AFTER pangkat");
    }
    if (!(await columnExists(connection, 'anggota', 'saldo_voucher'))) {
      await connection.query("ALTER TABLE anggota ADD COLUMN saldo_voucher DECIMAL(15,2) DEFAULT '0.00'");
    }
    if (!(await columnExists(connection, 'anggota', 'simpanan'))) {
      await connection.query("ALTER TABLE anggota ADD COLUMN simpanan DECIMAL(15,2) DEFAULT '0.00'");
    }
    if (!(await columnExists(connection, 'transaksi', 'dibayar_voucher'))) {
      await connection.query("ALTER TABLE transaksi ADD COLUMN dibayar_voucher DECIMAL(15,2) DEFAULT '0.00' AFTER total_keuntungan");
    }

    await connection.query(
      "ALTER TABLE pembelian MODIFY COLUMN status ENUM('Belum di Order','Menunggu','Dipesan','Diterima','Dimutasi','Ditunda','Batal') DEFAULT 'Belum di Order'"
    );
    if (!(await columnExists(connection, 'transaksi', 'metode_pembayaran'))) {
      await connection.query(
        "ALTER TABLE transaksi ADD COLUMN metode_pembayaran ENUM('Cash','Kredit','QRIS','Transfer Bank') DEFAULT 'Cash' AFTER dibayar_voucher"
      );
    } else {
      await connection.query(
        "ALTER TABLE transaksi MODIFY COLUMN metode_pembayaran ENUM('Cash','Kredit','QRIS','Transfer Bank') DEFAULT 'Cash'"
      );
    }
    if (!(await columnExists(connection, 'transaksi', 'status'))) {
      await connection.query(
        "ALTER TABLE transaksi ADD COLUMN status ENUM('Selesai','Dibatalkan') NOT NULL DEFAULT 'Selesai' AFTER metode_pembayaran"
      );
      await connection.query(
        "UPDATE transaksi SET status = 'Dibatalkan' WHERE total_bayar = 0"
      );
    }

    await connection.query(`
      CREATE TABLE IF NOT EXISTS jurnal_akuntansi (
        id_jurnal int NOT NULL AUTO_INCREMENT,
        tanggal datetime DEFAULT CURRENT_TIMESTAMP,
        keterangan varchar(255) NOT NULL,
        akun_debit varchar(100) NOT NULL,
        akun_kredit varchar(100) NOT NULL,
        nominal decimal(15,2) NOT NULL,
        id_transaksi_referensi int DEFAULT NULL,
        jenis_referensi enum('Penjualan','Pembelian','Pelunasan Hutang','Manual') DEFAULT 'Manual',
        PRIMARY KEY (id_jurnal)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(
      "ALTER TABLE jurnal_akuntansi MODIFY COLUMN jenis_referensi ENUM('Penjualan','Pembelian','Pelunasan Hutang','Manual') DEFAULT 'Manual'"
    );

    await connection.query(`
      CREATE TABLE IF NOT EXISTS hutang_supplier (
        id_hutang int NOT NULL AUTO_INCREMENT,
        id_pembelian int NOT NULL,
        id_supplier int NOT NULL,
        total_hutang decimal(15,2) NOT NULL DEFAULT '0.00',
        sisa_hutang decimal(15,2) NOT NULL DEFAULT '0.00',
        tanggal_jatuh_tempo date DEFAULT NULL,
        status_lunas enum('Belum Lunas','Sebagian','Lunas') DEFAULT 'Belum Lunas',
        created_at datetime DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id_hutang),
        KEY idx_hutang_pembelian (id_pembelian),
        KEY idx_hutang_supplier (id_supplier),
        CONSTRAINT fk_hutang_pembelian FOREIGN KEY (id_pembelian) REFERENCES pembelian (id_pembelian) ON DELETE CASCADE,
        CONSTRAINT fk_hutang_supplier FOREIGN KEY (id_supplier) REFERENCES supplier (id_supplier) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS riwayat_cicilan_hutang (
        id_cicilan int NOT NULL AUTO_INCREMENT,
        id_hutang int NOT NULL,
        nominal_bayar decimal(15,2) NOT NULL,
        metode_pembayaran varchar(50) DEFAULT 'Transfer',
        keterangan text,
        tanggal_bayar datetime DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id_cicilan),
        KEY idx_cicilan_hutang (id_hutang),
        CONSTRAINT fk_cicilan_hutang FOREIGN KEY (id_hutang) REFERENCES hutang_supplier (id_hutang) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS pengaturan_voucher (
        id int NOT NULL AUTO_INCREMENT,
        tanggal_distribusi int DEFAULT '1',
        nominal_voucher decimal(15,2) DEFAULT '100000.00',
        is_otomatis enum('aktif','nonaktif') DEFAULT 'aktif',
        terakhir_distribusi date DEFAULT NULL,
        updated_at timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS log_distribusi_voucher (
        id_log int NOT NULL AUTO_INCREMENT,
        tanggal_distribusi datetime DEFAULT CURRENT_TIMESTAMP,
        bulan_tahun varchar(50) DEFAULT NULL,
        periode_key varchar(7) DEFAULT NULL,
        jumlah_penerima int DEFAULT '0',
        total_nominal decimal(15,2) DEFAULT '0.00',
        metode enum('Otomatis','Manual') DEFAULT 'Manual',
        eksekutor varchar(100) DEFAULT 'Sistem',
        PRIMARY KEY (id_log),
        UNIQUE KEY uq_periode_distribusi (periode_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    if (!(await columnExists(connection, 'log_distribusi_voucher', 'periode_key'))) {
      await connection.query('ALTER TABLE log_distribusi_voucher ADD COLUMN periode_key VARCHAR(7) NULL AFTER bulan_tahun');
    }

    const [idxRows] = await connection.query(
      `SELECT INDEX_NAME FROM INFORMATION_SCHEMA.STATISTICS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'log_distribusi_voucher' AND INDEX_NAME = 'uq_periode_distribusi'`
    );
    if (idxRows.length === 0) {
      await connection.query('ALTER TABLE log_distribusi_voucher ADD UNIQUE KEY uq_periode_distribusi (periode_key)');
    }

    const [nrpColMeta] = await connection.query(
      `SELECT CHARACTER_SET_NAME, COLLATION_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'anggota' AND COLUMN_NAME = 'nrp'
       LIMIT 1`
    );
    const nrpCharset = (nrpColMeta && nrpColMeta[0] && nrpColMeta[0].CHARACTER_SET_NAME) || 'utf8mb4';
    const nrpCollation = (nrpColMeta && nrpColMeta[0] && nrpColMeta[0].COLLATION_NAME) || 'utf8mb4_unicode_ci';

    await connection.query(`
      CREATE TABLE IF NOT EXISTS klaim_voucher_bulanan (
        id_klaim int NOT NULL AUTO_INCREMENT,
        nrp varchar(50) CHARACTER SET ${nrpCharset} COLLATE ${nrpCollation} NOT NULL,
        tahun int NOT NULL,
        bulan tinyint NOT NULL,
        nominal decimal(15,2) NOT NULL DEFAULT '100000.00',
        kode_klaim varchar(40) NOT NULL,
        id_petugas int DEFAULT NULL,
        keterangan text,
        waktu_klaim datetime DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id_klaim),
        UNIQUE KEY uq_klaim_nrp_tahun_bulan (nrp, tahun, bulan),
        KEY idx_klaim_tahun_bulan (tahun, bulan),
        KEY fk_klaim_petugas (id_petugas),
        CONSTRAINT fk_klaim_anggota FOREIGN KEY (nrp) REFERENCES anggota (nrp) ON DELETE CASCADE,
        CONSTRAINT fk_klaim_petugas FOREIGN KEY (id_petugas) REFERENCES pengguna (id_pengguna) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=${nrpCollation}
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS penyesuaian_stok (
        id_penyesuaian int NOT NULL AUTO_INCREMENT,
        kode_penyesuaian varchar(40) NOT NULL,
        jenis_penyesuaian enum('Stock Opname','Barang Rusak','Kedaluwarsa') NOT NULL,
        id_barang int DEFAULT NULL,
        snapshot_nama_barang varchar(150) NOT NULL,
        snapshot_barcode varchar(100) DEFAULT NULL,
        lokasi enum('Gudang','Swalayan','Grosir') NOT NULL,
        stok_sistem int NOT NULL,
        stok_fisik int NOT NULL,
        selisih int NOT NULL,
        tanggal_kedaluwarsa date DEFAULT NULL,
        alasan text NOT NULL,
        id_pengguna int DEFAULT NULL,
        created_at datetime DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id_penyesuaian),
        UNIQUE KEY uq_kode_penyesuaian (kode_penyesuaian),
        KEY idx_penyesuaian_created (created_at),
        KEY idx_penyesuaian_barang (id_barang),
        KEY idx_penyesuaian_jenis (jenis_penyesuaian),
        CONSTRAINT fk_penyesuaian_barang FOREIGN KEY (id_barang) REFERENCES barang (id_barang) ON DELETE SET NULL,
        CONSTRAINT fk_penyesuaian_pengguna FOREIGN KEY (id_pengguna) REFERENCES pengguna (id_pengguna) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  } finally {
    if (shouldRelease && connection && typeof connection.release === 'function') {
      connection.release();
    }
  }
}

if (require.main === module) {
  migrateSchemaSync()
    .then(() => {
      console.log('Sinkronisasi skema database berhasil.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Sinkronisasi skema gagal:', err);
      process.exit(1);
    });
}

module.exports = {
  migrateSchemaSync
};
