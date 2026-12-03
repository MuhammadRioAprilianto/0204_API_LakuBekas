const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { str, int } = require('../utils/validators');
const { parsePage, pageMeta, limitClause, likePattern } = require('../utils/pagination');
const mappers = require('../utils/mappers');
const productModel = require('../models/product.model');

const NOTE_MAX = 200; // REQ-FAV-03

function toFavorite(row) {
  return {
    id: row.fav_id,
    note: row.fav_note || null,
    createdAt: row.fav_created_at,
    product: mappers.productSummary(row),
  };
}

const FAV_SELECT = `SELECT ${productModel.SUMMARY_COLUMNS}, f.id AS fav_id, f.note AS fav_note, f.created_at AS fav_created_at
  ${productModel.SUMMARY_FROM}`;

async function findOwned(id, userId) {
  const [rows] = await pool.execute(`${FAV_SELECT} WHERE f.id = ? AND f.user_id = ? LIMIT 1`, [userId, id, userId]);
  return rows[0] || null;
}

/** GET /favorites?q= (REQ-FAV-02, REQ-FAV-05): harga & status terkini, cari judul atau catatan */
async function list(req, res) {
  const page = parsePage(req.query);
  // f.id IS NOT NULL: hanya baris yang memang favorit milik pengguna ini
  const where = ['f.id IS NOT NULL', 'p.deleted_at IS NULL'];
  const params = [];
  if (str(req.query.q)) {
    where.push('(p.title LIKE ? OR f.note LIKE ?)');
    params.push(likePattern(req.query.q), likePattern(req.query.q));
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM favorites f JOIN products p ON p.id = f.product_id WHERE f.user_id = ? AND ${whereSql}`,
    [req.user.id, ...params]
  );
  const [rows] = await pool.execute(
    `${FAV_SELECT} WHERE ${whereSql} ORDER BY f.created_at DESC${limitClause(page)}`,
    [req.user.id, ...params]
  );
  return ok(res, rows.map(toFavorite), 'Berhasil', 200, pageMeta(page, total));
}

/** POST /favorites {productId, note?} (REQ-FAV-01) */
async function create(req, res) {
  const productId = int(req.body.productId);
  if (!Number.isInteger(productId)) throw new AppError(422, 'Barang wajib dipilih.', { productId: 'Barang wajib dipilih.' });
  const note = str(req.body.note);
  if (note.length > NOTE_MAX) throw new AppError(422, 'Catatan maksimal 200 karakter.', { note: 'Catatan maksimal 200 karakter.' });

  const product = await productModel.findRaw(null, productId);
  if (!product) throw new AppError(404, 'Barang tidak ditemukan.');
  if (product.seller_id === req.user.id) throw new AppError(409, 'Barang milik sendiri tidak dapat difavoritkan.');
  const [dup] = await pool.execute('SELECT id FROM favorites WHERE user_id = ? AND product_id = ? LIMIT 1', [req.user.id, productId]);
  if (dup[0]) throw new AppError(409, 'Barang sudah ada di Favorit.');

  const [result] = await pool.execute('INSERT INTO favorites (user_id, product_id, note) VALUES (?, ?, ?)', [
    req.user.id,
    productId,
    note || null,
  ]);
  return created(res, toFavorite(await findOwned(result.insertId, req.user.id)), 'Ditambahkan ke Favorit.');
}

/** PUT /favorites/{id} {note} (REQ-FAV-03) */
async function update(req, res) {
  const id = Number(req.params.id);
  if (!(await findOwned(id, req.user.id))) throw new AppError(404, 'Favorit tidak ditemukan.');
  const note = str(req.body.note);
  if (note.length > NOTE_MAX) throw new AppError(422, 'Catatan maksimal 200 karakter.', { note: 'Catatan maksimal 200 karakter.' });
  await pool.execute('UPDATE favorites SET note = ? WHERE id = ?', [note || null, id]);
  return ok(res, toFavorite(await findOwned(id, req.user.id)), 'Catatan disimpan.');
}

/** DELETE /favorites/{id} (REQ-FAV-04) */
async function remove(req, res) {
  const id = Number(req.params.id);
  const [result] = await pool.execute('DELETE FROM favorites WHERE id = ? AND user_id = ?', [id, req.user.id]);
  if (result.affectedRows === 0) throw new AppError(404, 'Favorit tidak ditemukan.');
  return ok(res, null, 'Dihapus dari Favorit.');
}

module.exports = { list, create, update, remove };
