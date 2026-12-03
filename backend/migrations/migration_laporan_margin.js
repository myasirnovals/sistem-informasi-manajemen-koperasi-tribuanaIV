const db = require('../src/config/db');

/**
 * Check whether a column exists on the given table in the current database.
 * @param {object} connection
 * @param {string} tableName
 * @param {string} columnName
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
 * Ensure transaksi.total_keuntungan and detail_transaksi.snapshot_harga_beli exist
 * for monthly/annual margin reports and backfill historical profit if empty.
 * @param {object} [externalConn]
 */
async function migrateLaporanMargin(externalConn = null) {
  const connection = externalConn || (await db.getConnection());
  const shouldRelease = !externalConn;

  try {
    if (!(await columnExists(connection, 'transaksi', 'total_keuntungan'))) {
      await connection.query(
        "ALTER TABLE transaksi ADD COLUMN total_keuntungan DECIMAL(15,2) DEFAULT '0.00' AFTER total_bayar"
      );
    }

    if (!(await columnExists(connection, 'detail_transaksi', 'snapshot_harga_beli'))) {
      await connection.query(
        "ALTER TABLE detail_transaksi ADD COLUMN snapshot_harga_beli DECIMAL(15,2) DEFAULT '0.00' AFTER snapshot_nama_barang"
      );
    }

    // Backfill snapshot_harga_beli where still 0 and master barang exists
    await connection.query(`
      UPDATE detail_transaksi dt
      INNER JOIN barang b ON dt.id_barang = b.id_barang
      SET dt.snapshot_harga_beli = COALESCE(b.harga_beli, 0)
      WHERE COALESCE(dt.snapshot_harga_beli, 0) = 0 AND COALESCE(b.harga_beli, 0) > 0
    `);

    // Backfill transaksi.total_keuntungan for non-void transactions whose profit is still 0
    await connection.query(`
      UPDATE transaksi t
      INNER JOIN (
        SELECT dt.id_transaksi,
               SUM(dt.subtotal - (COALESCE(NULLIF(dt.snapshot_harga_beli, 0), b.harga_beli, 0) * dt.quantity_barang)) AS calc_keuntungan
        FROM detail_transaksi dt
        LEFT JOIN barang b ON dt.id_barang = b.id_barang
        GROUP BY dt.id_transaksi
      ) agg ON t.id_transaksi = agg.id_transaksi
      SET t.total_keuntungan = agg.calc_keuntungan
      WHERE t.total_bayar > 0 AND COALESCE(t.total_keuntungan, 0) = 0
    `);
  } finally {
    if (shouldRelease && connection && typeof connection.release === 'function') {
      connection.release();
    }
  }
}

if (require.main === module) {
  migrateLaporanMargin()
    .then(() => {
      console.log('Migrasi kolom margin laba laporan berhasil.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Migrasi laporan gagal:', err);
      process.exit(1);
    });
}

module.exports = {
  migrateLaporanMargin
};
