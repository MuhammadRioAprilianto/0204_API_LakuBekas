/**
 * Membuat database (bila belum ada) lalu menjalankan schema.sql.
 * PERINGATAN: semua tabel dihapus lalu dibuat ulang.
 * Pakai: npm run db:init
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const env = require('../src/config/env');

async function main() {
  const conn = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    multipleStatements: true,
  });
  const dbName = env.db.database.replace(/[^a-zA-Z0-9_]/g, '');
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await conn.query(`USE \`${dbName}\``);
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  await conn.query(sql);
  await conn.end();
  console.log(`Database "${dbName}" siap: 13 tabel dibuat.`);
}

main().catch((err) => {
  console.error('Gagal inisialisasi database:', err.message);
  process.exit(1);
});
