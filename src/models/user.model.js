const pool = require('../config/db');
const { likePattern, limitClause } = require('../utils/pagination');

/** Mengubah baris tabel users menjadi objek JSON yang aman dikirim ke pemilik akun (tanpa password_hash). */
function toPublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    city: row.city,
    status: row.status,
    createdAt: row.created_at,
  };
}

async function findByEmail(email) {
  const [rows] = await pool.execute('SELECT * FROM users WHERE email = ? LIMIT 1', [email.toLowerCase()]);
  return rows[0] || null;
}

async function findById(id) {
  const [rows] = await pool.execute('SELECT * FROM users WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
}

async function create({ name, email, phone, passwordHash, role = 'member' }) {
  const [result] = await pool.execute(
    'INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
    [name, email.toLowerCase(), phone, passwordHash, role]
  );
  return findById(result.insertId);
}

/** REQ-PRF-01 */
async function updateProfile(id, { name, phone, city, bio }) {
  await pool.execute('UPDATE users SET name = ?, phone = ?, city = ?, bio = ? WHERE id = ?', [
    name,
    phone,
    city || null,
    bio || null,
    id,
  ]);
  return findById(id);
}

/** REQ-PRF-02 */
async function updateAvatar(id, avatarUrl) {
  await pool.execute('UPDATE users SET avatar_url = ? WHERE id = ?', [avatarUrl, id]);
  return findById(id);
}

/** Profil publik penjual (REQ-PRF-08): rating, jumlah terjual, jumlah iklan aktif. */
async function findPublicProfile(id) {
  const [rows] = await pool.execute(
    `SELECT u.*,
       (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.seller_id = u.id) AS rating_avg,
       (SELECT COUNT(*) FROM reviews r WHERE r.seller_id = u.id) AS rating_count,
       (SELECT COUNT(*) FROM transactions t WHERE t.seller_id = u.id AND t.status = 'completed') AS sold_count,
       (SELECT COUNT(*) FROM products p WHERE p.seller_id = u.id AND p.status = 'active' AND p.deleted_at IS NULL) AS active_count
     FROM users u WHERE u.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] || null;
}

/** REQ-ADM-02: daftar Member untuk Admin, dapat dicari (nama/email) dan difilter status. */
async function listForAdmin({ q, status }, page) {
  const where = ["u.role = 'member'"];
  const params = [];
  if (q) {
    where.push('(u.name LIKE ? OR u.email LIKE ?)');
    params.push(likePattern(q), likePattern(q));
  }
  if (status === 'active' || status === 'suspended') {
    where.push('u.status = ?');
    params.push(status);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM users u WHERE ${whereSql}`, params);
  const [rows] = await pool.execute(
    `SELECT u.*,
       (SELECT COUNT(*) FROM products p WHERE p.seller_id = u.id AND p.deleted_at IS NULL) AS product_count
     FROM users u WHERE ${whereSql} ORDER BY u.created_at DESC${limitClause(page)}`,
    params
  );
  return { rows, total };
}

/** REQ-ADM-03, REQ-RPT-06 */
async function setStatus(db, id, status, reason) {
  await (db || pool).execute('UPDATE users SET status = ?, suspend_reason = ? WHERE id = ?', [
    status,
    status === 'suspended' ? reason : null,
    id,
  ]);
}

module.exports = {
  toPublicUser,
  findByEmail,
  findById,
  create,
  updateProfile,
  updateAvatar,
  findPublicProfile,
  listForAdmin,
  setStatus,
};
