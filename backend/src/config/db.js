const mysql = require('mysql2/promise');
require('dotenv').config();
const { parseDatabaseConfig } = require('./env');

const poolConfig = parseDatabaseConfig(process.env);
const pool = mysql.createPool(poolConfig);

// Hindari koneksi eager yang tidak perlu saat serverless cold start / unit test
if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
  pool.getConnection()
    .then((connection) => {
      console.log(`Database connected successfully (${poolConfig.host}:${poolConfig.port}/${poolConfig.database})`);
      connection.release();
    })
    .catch((err) => {
      console.error('Database connection failed:', err.message);
    });
}

module.exports = pool;
