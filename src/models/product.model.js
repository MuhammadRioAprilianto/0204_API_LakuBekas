const pool = require('../config/db');

/**
 * Kolom ringkasan barang untuk kartu/daftar. Parameter pertama query adalah id pengguna yang login
 * (atau 0 untuk Guest) agar status favorit ikut terbaca dalam satu query.
 */
const SUMMARY_COLUMNS = `p.id, p.title, p.price, p.\`condition\`, p.is_negotiable, p.city_name, p.status, p.block_reason,
  p.view_count, p.category_id, c.name AS category_name, p.seller_id, u.name AS seller_name, p.created_at, p.updated_at,
  (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1)
    AS thumbnail_url,
  f.id AS favorite_id`;

const SUMMARY_FROM = `FROM products p
  JOIN categories c ON c.id = p.category_id
  JOIN users u ON u.id = p.seller_id
  LEFT JOIN favorites f ON f.product_id = p.id AND f.user_id = ?`;

/** Status transaksi yang masih berjalan (REQ-PRD-06, REQ-TRX-03). */
const RUNNING_TRX = "('waiting','confirmed','handover')";

async function findRaw(db, id) {
  const [rows] = await (db || pool).execute('SELECT * FROM products WHERE id = ? AND deleted_at IS NULL LIMIT 1', [id]);
  return rows[0] || null;
}

async function findDetail(id, viewerId) {
  const [rows] = await pool.execute(
    `SELECT p.*, c.name AS category_name, c.icon AS category_icon,
       u.name AS seller_name, u.avatar_url AS seller_avatar_url, u.city AS seller_city,
       u.created_at AS seller_created_at, u.status AS seller_status,
       (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.seller_id = u.id) AS seller_rating_avg,
       (SELECT COUNT(*) FROM reviews r WHERE r.seller_id = u.id) AS seller_rating_count,
       (SELECT COUNT(*) FROM transactions t WHERE t.seller_id = u.id AND t.status = 'completed') AS seller_sold_count,
       f.id AS favorite_id
     FROM products p
     JOIN categories c ON c.id = p.category_id
     JOIN users u ON u.id = p.seller_id
     LEFT JOIN favorites f ON f.product_id = p.id AND f.user_id = ?
     WHERE p.id = ? AND p.deleted_at IS NULL LIMIT 1`,
    [viewerId || 0, id]
  );
  return rows[0] || null;
}

async function images(db, productId) {
  const [rows] = await (db || pool).execute(
    'SELECT id, image_url, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order ASC, id ASC',
    [productId]
  );
  return rows;
}

async function countRunningTransactions(db, productId) {
  const [[{ total }]] = await (db || pool).execute(
    `SELECT COUNT(*) AS total FROM transactions WHERE product_id = ? AND status IN ${RUNNING_TRX}`,
    [productId]
  );
  return Number(total);
}

/** Pengguna yang memfavoritkan barang (untuk notifikasi perubahan harga). */
async function favoritedBy(db, productId) {
  const [rows] = await (db || pool).execute('SELECT user_id FROM favorites WHERE product_id = ?', [productId]);
  return rows.map((r) => r.user_id);
}

module.exports = { SUMMARY_COLUMNS, SUMMARY_FROM, RUNNING_TRX, findRaw, findDetail, images, countRunningTransactions, favoritedBy };
