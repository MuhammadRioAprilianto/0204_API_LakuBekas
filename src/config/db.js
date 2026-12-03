const mysql = require('mysql2/promise');
const env = require('./env');

// Pool koneksi MySQL. Semua query memakai prepared statement (pool.execute)
// sehingga aman dari SQL injection (NFR-SEC-05).
const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.database,
  waitForConnections: true,
  connectionLimit: 10,
  timezone: '+07:00',
  dateStrings: false,
  decimalNumbers: true, // DECIMAL(12,0) dikembalikan sebagai number, bukan string
});

// Zona waktu sesi MySQL disamakan dengan WIB agar NOW() dan CURRENT_TIMESTAMP konsisten (SRS 6.4).
pool.on('connection', (connection) => {
  connection.query("SET time_zone = '+07:00'");
});

/**
 * Menjalankan beberapa query sebagai satu transaksi database.
 * Bila callback melempar error, semua perubahan dibatalkan (rollback).
 *
 * @example
 * await withTransaction(async (conn) => {
 *   await conn.execute('UPDATE products SET status = ? WHERE id = ?', ['reserved', id]);
 *   await conn.execute('UPDATE offers SET status = ? WHERE product_id = ?', ['rejected', id]);
 * });
 */
async function withTransaction(callback) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await callback(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = pool;
module.exports.withTransaction = withTransaction;
