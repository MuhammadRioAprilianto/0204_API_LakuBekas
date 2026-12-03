const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateCategory, hasErrors, str, toBool } = require('../utils/validators');
const { likePattern } = require('../utils/pagination');
const mappers = require('../utils/mappers');

const SELECT = `SELECT c.*,
  (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'active' AND p.deleted_at IS NULL) AS product_count
  FROM categories c`;

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

async function findById(id) {
  const [rows] = await pool.execute(`${SELECT} WHERE c.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function ensureUniqueName(name, exceptId = 0) {
  const [rows] = await pool.execute('SELECT id FROM categories WHERE (name = ? OR slug = ?) AND id <> ? LIMIT 1', [
    name,
    slugify(name),
    exceptId,
  ]);
  if (rows[0]) throw new AppError(409, 'Nama kategori sudah dipakai.', { name: 'Nama kategori sudah dipakai.' });
}

/**
 * GET /categories?q= (REQ-CAT-02, REQ-CAT-05)
 * Pengguna umum hanya melihat kategori aktif; Admin melihat semua termasuk yang nonaktif.
 */
async function list(req, res) {
  const isAdmin = req.user && req.user.role === 'admin';
  const where = [];
  const params = [];
  if (!isAdmin) where.push('c.is_active = 1');
  if (str(req.query.q)) {
    where.push('c.name LIKE ?');
    params.push(likePattern(req.query.q));
  }
  const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : '';
  const [rows] = await pool.execute(`${SELECT}${whereSql} ORDER BY c.name ASC`, params);
  return ok(res, rows.map(mappers.category));
}

/** GET /categories/{id} */
async function detail(req, res) {
  const row = await findById(Number(req.params.id));
  if (!row) throw new AppError(404, 'Kategori tidak ditemukan.');
  return ok(res, mappers.category(row));
}

/** POST /categories (REQ-CAT-01) */
async function create(req, res) {
  const errors = validateCategory(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data kategori tidak valid.', errors);
  const name = str(req.body.name);
  await ensureUniqueName(name);
  const isActive = req.body.isActive === undefined ? 1 : toBool(req.body.isActive) ? 1 : 0;
  const [result] = await pool.execute(
    'INSERT INTO categories (name, slug, icon, description, is_active) VALUES (?, ?, ?, ?, ?)',
    [name, slugify(name), str(req.body.icon), str(req.body.description) || null, isActive]
  );
  return created(res, mappers.category(await findById(result.insertId)), 'Kategori berhasil ditambahkan.');
}

/** PUT /categories/{id} (REQ-CAT-03) */
async function update(req, res) {
  const id = Number(req.params.id);
  if (!(await findById(id))) throw new AppError(404, 'Kategori tidak ditemukan.');
  const errors = validateCategory(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data kategori tidak valid.', errors);
  const name = str(req.body.name);
  await ensureUniqueName(name, id);
  await pool.execute('UPDATE categories SET name = ?, slug = ?, icon = ?, description = ?, is_active = ? WHERE id = ?', [
    name,
    slugify(name),
    str(req.body.icon),
    str(req.body.description) || null,
    toBool(req.body.isActive) ? 1 : 0,
    id,
  ]);
  return ok(res, mappers.category(await findById(id)), 'Kategori berhasil diperbarui.');
}

/** DELETE /categories/{id} (REQ-CAT-04): kategori yang masih dipakai barang hanya dapat dinonaktifkan */
async function remove(req, res) {
  const id = Number(req.params.id);
  if (!(await findById(id))) throw new AppError(404, 'Kategori tidak ditemukan.');
  const [[{ used }]] = await pool.execute('SELECT COUNT(*) AS used FROM products WHERE category_id = ?', [id]);
  if (Number(used) > 0) {
    throw new AppError(409, 'Kategori masih dipakai barang. Nonaktifkan kategori ini sebagai gantinya.');
  }
  await pool.execute('DELETE FROM categories WHERE id = ?', [id]);
  return ok(res, null, 'Kategori berhasil dihapus.');
}

module.exports = { list, detail, create, update, remove };
