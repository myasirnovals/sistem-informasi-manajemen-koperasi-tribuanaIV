const db = require('../src/config/db');

/**
 * Check whether a column exists on the given table in the current database.
 * @param {object} connection - MySQL connection or pool
 * @param {string} tableName - Table name
 * @param {string} columnName - Column name
 * @returns {Promise<boolean>}
 */
async function columnExists(connection, tableName, columnName) {
  const [rows] = await connection.query(
    `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [tableName, columnName]
  );
  return rows.length > 0;
}

/**
 * Check whether a table exists in the current database.
 * @param {object} connection - MySQL connection or pool
 * @param {string} tableName - Table name
 * @returns {Promise<boolean>}
 */
async function tableExists(connection, tableName) {
  const [rows] = await connection.query(
    `SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tableName]
  );
  return rows.length > 0;
}

/**
 * Check whether a foreign key constraint exists on the given table.
 * @param {object} connection - MySQL connection or pool
 * @param {string} tableName - Table name
 * @param {string} constraintName - Foreign key constraint name
 * @returns {Promise<boolean>}
 */
async function constraintExists(connection, tableName, constraintName) {
  const [rows] = await connection.query(
    `SELECT CONSTRAINT_NAME FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CONSTRAINT_NAME = ?`,
    [tableName, constraintName]
  );
  return rows.length > 0;
}

/**
 * Apply idempotent schema updates for supervisor PIN and void_log audit table.
 * @param {object} [externalConn] - Optional MySQL connection for testing/reuse
 */
async function migrateVoidSecurity(externalConn = null) {
  const connection = externalConn || (await db.getConnection());
  const shouldRelease = !externalConn;

  try {
    // 1. Add nullable hashed PIN column to pengguna
    if (!(await columnExists(connection, 'pengguna', 'pin'))) {
      await connection.query(
        'ALTER TABLE pengguna ADD COLUMN pin VARCHAR(255) DEFAULT NULL AFTER id_role'
      );
    }

    // 2. Create or alter void_log table
    const hasVoidLog = await tableExists(connection, 'void_log');
    if (!hasVoidLog) {
      await connection.query(`
        CREATE TABLE void_log (
          id_void int NOT NULL AUTO_INCREMENT,
          id_transaksi int DEFAULT NULL,
          id_barang int DEFAULT NULL,
          id_kasir int NOT NULL,
          id_otorisator int NOT NULL,
          alasan text,
          supervisor_pin varchar(255) NOT NULL,
          nominal_batal decimal(15,2) NOT NULL DEFAULT '0.00',
          timestamp datetime DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (id_void),
          KEY idx_void_transaksi (id_transaksi),
          KEY idx_void_barang (id_barang),
          KEY fk_void_kasir (id_kasir),
          KEY fk_void_otorisator (id_otorisator),
          CONSTRAINT fk_void_transaksi FOREIGN KEY (id_transaksi) REFERENCES transaksi (id_transaksi) ON DELETE SET NULL,
          CONSTRAINT fk_void_barang FOREIGN KEY (id_barang) REFERENCES barang (id_barang) ON DELETE SET NULL,
          CONSTRAINT fk_void_kasir FOREIGN KEY (id_kasir) REFERENCES pengguna (id_pengguna),
          CONSTRAINT fk_void_otorisator FOREIGN KEY (id_otorisator) REFERENCES pengguna (id_pengguna)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
      `);
      return;
    }

    if (!(await columnExists(connection, 'void_log', 'id_transaksi'))) {
      await connection.query(
        'ALTER TABLE void_log ADD COLUMN id_transaksi INT DEFAULT NULL AFTER id_void'
      );
    }
    if (!(await columnExists(connection, 'void_log', 'id_barang'))) {
      await connection.query(
        'ALTER TABLE void_log ADD COLUMN id_barang INT DEFAULT NULL AFTER id_transaksi'
      );
    }
    if (!(await columnExists(connection, 'void_log', 'supervisor_pin'))) {
      await connection.query(
        "ALTER TABLE void_log ADD COLUMN supervisor_pin VARCHAR(255) NOT NULL DEFAULT '' AFTER alasan"
      );
    }
    if (!(await columnExists(connection, 'void_log', 'timestamp'))) {
      await connection.query(
        'ALTER TABLE void_log ADD COLUMN timestamp DATETIME DEFAULT CURRENT_TIMESTAMP AFTER nominal_batal'
      );
    }

    // Migrate old `waktu` column into `timestamp` and drop duplicate column
    if (await columnExists(connection, 'void_log', 'waktu')) {
      await connection.query('UPDATE void_log SET timestamp = COALESCE(timestamp, waktu)');
      await connection.query('ALTER TABLE void_log DROP COLUMN waktu');
    }

    await connection.query(
      "ALTER TABLE void_log MODIFY COLUMN nominal_batal DECIMAL(15,2) NOT NULL DEFAULT '0.00'"
    );

    if (!(await constraintExists(connection, 'void_log', 'fk_void_transaksi'))) {
      await connection.query(
        'ALTER TABLE void_log ADD INDEX idx_void_transaksi (id_transaksi), ADD CONSTRAINT fk_void_transaksi FOREIGN KEY (id_transaksi) REFERENCES transaksi (id_transaksi) ON DELETE SET NULL'
      );
    }
    if (!(await constraintExists(connection, 'void_log', 'fk_void_barang'))) {
      await connection.query(
        'ALTER TABLE void_log ADD INDEX idx_void_barang (id_barang), ADD CONSTRAINT fk_void_barang FOREIGN KEY (id_barang) REFERENCES barang (id_barang) ON DELETE SET NULL'
      );
    }
  } finally {
    if (shouldRelease && connection && typeof connection.release === 'function') {
      connection.release();
    }
  }
}

if (require.main === module) {
  migrateVoidSecurity()
    .then(() => {
      console.log('Migrasi void_log dan kolom pin pengguna berhasil.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migrasi gagal:', err);
      process.exit(1);
    });
}

module.exports = {
  migrateVoidSecurity
};
