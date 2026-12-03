const pool = require('../config/db');
const { withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateReview, hasErrors, str, int, toBool } = require('../utils/validators');
const { parsePage, pageMeta, limitClause, likePattern } = require('../utils/pagination');
const { notify } = require('../utils/notify');
const trxModel = require('../models/transaction.model');

const REVIEW_SELECT = `SELECT r.*, u.name AS reviewer_name, u.avatar_url AS reviewer_avatar_url, s.name AS seller_name,
    t.code AS trx_code, p.id AS product_id, p.title AS product_title,
    (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1)
      AS thumbnail_url
  FROM reviews r
  JOIN users u ON u.id = r.reviewer_id
  JOIN users s ON s.id = r.seller_id
  JOIN transactions t ON t.id = r.transaction_id
  JOIN products p ON p.id = t.product_id`;

function toReview(row, viewerId) {
  const mine = !!viewerId && row.reviewer_id === viewerId;
  return {
    id: row.id,
    transactionId: row.transaction_id,
    transactionCode: row.trx_code,
    rating: row.rating,
    comment: row.comment,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    isMine: mine,
    canEdit: mine && trxModel.canEditReview(row.created_at),
    reviewer: { id: row.reviewer_id, name: row.reviewer_name, avatarUrl: row.reviewer_avatar_url },
    seller: { id: row.seller_id, name: row.seller_name },
    product: { id: row.product_id, title: row.product_title, thumbnailUrl: row.thumbnail_url },
  };
}

async function findById(id) {
  const [rows] = await pool.execute(`${REVIEW_SELECT} WHERE r.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

/**
 * GET /reviews?seller_id=&mine=1&rating=&q= (REQ-REV-02, REQ-REV-05)
 * seller_id: ulasan di profil publik penjual. mine=1: "Ulasan Saya" (wajib login).
 */
async function list(req, res) {
  const page = parsePage(req.query);
  const viewerId = req.user ? req.user.id : 0;
  const where = [];
  const params = [];
  if (toBool(req.query.mine)) {
    if (!viewerId) throw new AppError(401, 'Silakan masuk terlebih dahulu.');
    where.push('r.reviewer_id = ?');
    params.push(viewerId);
  } else {
    const sellerId = int(req.query.seller_id);
    if (!Number.isInteger(sellerId)) throw new AppError(400, 'Parameter seller_id atau mine wajib diisi.');
    where.push('r.seller_id = ?');
    params.push(sellerId);
  }
  const rating = int(req.query.rating);
  if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
    where.push('r.rating = ?');
    params.push(rating);
  }
  if (str(req.query.q)) {
    where.push('r.comment LIKE ?');
    params.push(likePattern(req.query.q));
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM reviews r WHERE ${whereSql}`, params);
  const [rows] = await pool.execute(`${REVIEW_SELECT} WHERE ${whereSql} ORDER BY r.created_at DESC${limitClause(page)}`, params);
  return ok(res, rows.map((r) => toReview(r, viewerId)), 'Berhasil', 200, pageMeta(page, total));
}

/** POST /reviews {transactionId, rating, comment?} (REQ-REV-01) */
async function create(req, res) {
  const trx = await trxModel.findRaw(null, int(req.body.transactionId) || 0);
  if (!trx || trx.buyer_id !== req.user.id) throw new AppError(404, 'Transaksi tidak ditemukan.');
  if (trx.status !== 'completed') throw new AppError(409, 'Ulasan hanya dapat diberikan untuk transaksi Selesai.');
  const errors = validateReview(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data ulasan tidak valid.', errors);
  const [dup] = await pool.execute('SELECT id FROM reviews WHERE transaction_id = ? LIMIT 1', [trx.id]);
  if (dup[0]) throw new AppError(409, 'Transaksi ini sudah diulas.');

  const rating = int(req.body.rating);
  const id = await withTransaction(async (conn) => {
    const [result] = await conn.execute(
      'INSERT INTO reviews (transaction_id, reviewer_id, seller_id, rating, comment) VALUES (?, ?, ?, ?, ?)',
      [trx.id, req.user.id, trx.seller_id, rating, str(req.body.comment) || null]
    );
    await notify(conn, trx.seller_id, {
      type: 'review_new',
      title: 'Ulasan baru',
      body: `${req.user.name} memberi ${rating} bintang untuk transaksi ${trx.code}.`,
      refType: 'transaction',
      refId: trx.id,
    });
    return result.insertId;
  });
  return created(res, toReview(await findById(id), req.user.id), 'Terima kasih atas ulasanmu.');
}

/** PUT /reviews/{id} — dalam 7 hari sejak dibuat (REQ-REV-03) */
async function update(req, res) {
  const row = await findById(Number(req.params.id));
  if (!row || row.reviewer_id !== req.user.id) throw new AppError(404, 'Ulasan tidak ditemukan.');
  if (!trxModel.canEditReview(row.created_at)) throw new AppError(409, 'Ulasan hanya dapat diubah dalam 7 hari sejak dibuat.');
  const errors = validateReview(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data ulasan tidak valid.', errors);
  await pool.execute('UPDATE reviews SET rating = ?, comment = ? WHERE id = ?', [
    int(req.body.rating),
    str(req.body.comment) || null,
    row.id,
  ]);
  return ok(res, toReview(await findById(row.id), req.user.id), 'Ulasan diperbarui.');
}

/** DELETE /reviews/{id} (REQ-REV-04): rating rata-rata dihitung ulang otomatis karena selalu dihitung dari tabel */
async function remove(req, res) {
  const [result] = await pool.execute('DELETE FROM reviews WHERE id = ? AND reviewer_id = ?', [Number(req.params.id), req.user.id]);
  if (result.affectedRows === 0) throw new AppError(404, 'Ulasan tidak ditemukan.');
  return ok(res, null, 'Ulasan dihapus.');
}

module.exports = { list, create, update, remove };
