const db = require('../src/config/db');

/**
 * Create rekonsiliasi_kas table idempotently if it does not yet exist.
 * @param {object} [externalConn]
 */
async function migrateRekonsiliasiKas(externalConn = null) {
  const connection = externalConn || (await db.getConnection());
  const shouldRelease = !externalConn;

  try {
    await connection.query(`
      CREATE TABLE IF NOT EXISTS rekonsiliasi_kas (
        id_rekonsiliasi int NOT NULL AUTO_INCREMENT,
        tanggal date NOT NULL,
        shift varchar(30) DEFAULT 'Harian',
        id_kasir int NOT NULL,
        id_verifikator int DEFAULT NULL,
        total_omzet decimal(15,2) NOT NULL DEFAULT '0.00',
        total_transaksi_tunai decimal(15,2) NOT NULL DEFAULT '0.00',
        total_voucher decimal(15,2) NOT NULL DEFAULT '0.00',
        total_non_tunai decimal(15,2) NOT NULL DEFAULT '0.00',
        modal_awal decimal(15,2) NOT NULL DEFAULT '0.00',
        uang_sistem decimal(15,2) NOT NULL DEFAULT '0.00',
        uang_fisik decimal(15,2) NOT NULL,
        selisih decimal(15,2) NOT NULL DEFAULT '0.00',
        status enum('Sesuai','Lebih','Kurang') NOT NULL DEFAULT 'Sesuai',
        status_verifikasi enum('Menunggu Verifikasi','Terverifikasi') NOT NULL DEFAULT 'Menunggu Verifikasi',
        catatan text,
        created_at datetime DEFAULT CURRENT_TIMESTAMP,
        verified_at datetime DEFAULT NULL,
        PRIMARY KEY (id_rekonsiliasi),
        KEY idx_rekon_tanggal (tanggal),
        KEY fk_rekon_kasir (id_kasir),
        KEY fk_rekon_verifikator (id_verifikator),
        CONSTRAINT fk_rekon_kasir FOREIGN KEY (id_kasir) REFERENCES pengguna (id_pengguna),
        CONSTRAINT fk_rekon_verifikator FOREIGN KEY (id_verifikator) REFERENCES pengguna (id_pengguna) ON DELETE SET NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
    `);
  } finally {
    if (shouldRelease && connection && typeof connection.release === 'function') {
      connection.release();
    }
  }
}

if (require.main === module) {
  migrateRekonsiliasiKas()
    .then(() => {
      console.log('Migrasi tabel rekonsiliasi_kas berhasil.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migrasi rekonsiliasi_kas gagal:', err);
      process.exit(1);
    });
}

module.exports = {
  migrateRekonsiliasiKas
};
