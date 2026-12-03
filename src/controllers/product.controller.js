const pool = require('../config/db');
const { withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateProduct, hasErrors, str, int, toBool, CONDITIONS } = require('../utils/validators');
const { parsePage, pageMeta, limitClause, likePattern } = require('../utils/pagination');
const { publicPath, removeUpload } = require('../middleware/upload');
const { notify } = require('../utils/notify');
const { rupiah, bool } = require('../utils/format');
const mappers = require('../utils/mappers');
const productModel = require('../models/product.model');
const offerModel = require('../models/offer.model');

const SORTS = {
  newest: 'p.created_at DESC',
  cheapest: 'p.price ASC, p.created_at DESC',
  priciest: 'p.price DESC, p.created_at DESC',
};
const MY_STATUSES = ['active', 'reserved', 'sold', 'archived', 'blocked'];
const MAX_IMAGES = 5;

/**
 * GET /products — jelajah & pencarian (REQ-SRC-01..04)
 * ?q, category_id, min_price, max_price, condition, city, negotiable, seller_id, sort, page, limit
 */
async function search(req, res) {
  const page = parsePage(req.query);
  const viewerId = req.user ? req.user.id : 0;
  const where = ["p.deleted_at IS NULL", "p.status = 'active'", "u.status = 'active'"];
  const params = [];

  const sellerId = int(req.query.seller_id);
  if (Number.isInteger(sellerId) && sellerId > 0) {
    where.push('p.seller_id = ?');
    params.push(sellerId);
  } else if (viewerId) {
    where.push('p.seller_id <> ?'); // REQ-SRC-01: barang milik sendiri tidak tampil
    params.push(viewerId);
  }
  if (str(req.query.q)) {
    where.push('(p.title LIKE ? OR p.description LIKE ?)');
    params.push(likePattern(req.query.q), likePattern(req.query.q));
  }
  const categoryId = int(req.query.category_id);
  if (Number.isInteger(categoryId) && categoryId > 0) {
    where.push('p.category_id = ?');
    params.push(categoryId);
  }
  const minPrice = int(req.query.min_price);
  if (Number.isInteger(minPrice) && minPrice > 0) {
    where.push('p.price >= ?');
    params.push(minPrice);
  }
  const maxPrice = int(req.query.max_price);
  if (Number.isInteger(maxPrice) && maxPrice > 0) {
    where.push('p.price <= ?');
    params.push(maxPrice);
  }
  const conditions = str(req.query.condition)
    .split(',')
    .map((c) => c.trim())
    .filter((c) => CONDITIONS.includes(c));
  if (conditions.length) {
    where.push(`p.\`condition\` IN (${conditions.map(() => '?').join(',')})`);
    params.push(...conditions);
  }
  if (str(req.query.city)) {
    where.push('p.city_name LIKE ?');
    params.push(likePattern(req.query.city));
  }
  if (toBool(req.query.negotiable)) where.push('p.is_negotiable = 1');

  const whereSql = where.join(' AND ');
  const orderSql = SORTS[req.query.sort] || SORTS.newest;

  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM products p JOIN users u ON u.id = p.seller_id WHERE ${whereSql}`,
    params
  );
  const [rows] = await pool.execute(
    `SELECT ${productModel.SUMMARY_COLUMNS} ${productModel.SUMMARY_FROM} WHERE ${whereSql} ORDER BY ${orderSql}${limitClause(page)}`,
    [viewerId, ...params]
  );
  return ok(res, rows.map(mappers.productSummary), 'Berhasil', 200, pageMeta(page, total));
}

/** GET /products/mine?status=&q= — "Barang Saya" (REQ-PRD-03, REQ-PRD-07) */
async function mine(req, res) {
  const page = parsePage(req.query);
  const where = ['p.deleted_at IS NULL', 'p.seller_id = ?'];
  const params = [req.user.id];
  if (MY_STATUSES.includes(req.query.status)) {
    where.push('p.status = ?');
    params.push(req.query.status);
  }
  if (str(req.query.q)) {
    where.push('p.title LIKE ?');
    params.push(likePattern(req.query.q));
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.execute(`SELECT COUNT(*) AS total FROM products p WHERE ${whereSql}`, params);
  const [rows] = await pool.execute(
    `SELECT ${productModel.SUMMARY_COLUMNS},
       (SELECT COUNT(*) FROM offers o WHERE o.product_id = p.id AND o.status IN ${offerModel.ACTIVE_STATUSES}) AS offer_count
     ${productModel.SUMMARY_FROM} WHERE ${whereSql} ORDER BY p.updated_at DESC${limitClause(page)}`,
    [req.user.id, ...params]
  );
  return ok(res, rows.map(mappers.productSummary), 'Berhasil', 200, pageMeta(page, total));
}

async function buildDetail(id, viewer) {
  const row = await productModel.findDetail(id, viewer ? viewer.id : 0);
  if (!row) return null;
  const isOwner = !!viewer && viewer.id === row.seller_id;
  const isAdmin = !!viewer && viewer.role === 'admin';
  // Iklan diarsipkan/diblokir dan iklan milik akun ditangguhkan hanya terlihat oleh pemilik dan Admin
  const hidden = ['archived', 'blocked'].includes(row.status) || row.seller_status !== 'active';
  if (hidden && !isOwner && !isAdmin) return null;

  const imgs = await productModel.images(null, id);
  let myOffer = null;
  let myTransactionId = null;
  if (viewer && !isOwner) {
    const [offers] = await pool.execute(
      `SELECT id, status, offered_price, counter_price, final_price FROM offers
       WHERE product_id = ? AND buyer_id = ? AND status IN ('pending','countered','accepted')
       ORDER BY updated_at DESC LIMIT 1`,
      [id, viewer.id]
    );
    if (offers[0]) {
      myOffer = {
        id: offers[0].id,
        status: offers[0].status,
        offeredPrice: Number(offers[0].offered_price),
        counterPrice: offers[0].counter_price === null ? null : Number(offers[0].counter_price),
        finalPrice: offers[0].final_price === null ? null : Number(offers[0].final_price),
      };
    }
    const [trx] = await pool.execute(
      `SELECT id FROM transactions WHERE product_id = ? AND buyer_id = ? AND status IN ${productModel.RUNNING_TRX} LIMIT 1`,
      [id, viewer.id]
    );
    if (trx[0]) myTransactionId = trx[0].id;
  }
  const running = await productModel.countRunningTransactions(null, id);

  return {
    id: row.id,
    title: row.title,
    description: row.description,
    price: Number(row.price),
    condition: row.condition,
    isNegotiable: bool(row.is_negotiable),
    cityName: row.city_name,
    status: row.status,
    blockReason: row.block_reason,
    viewCount: Number(row.view_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    category: { id: row.category_id, name: row.category_name, icon: row.category_icon },
    images: imgs.map((i) => ({ id: i.id, url: i.image_url, sortOrder: i.sort_order })),
    seller: {
      id: row.seller_id,
      name: row.seller_name,
      avatarUrl: row.seller_avatar_url,
      city: row.seller_city,
      createdAt: row.seller_created_at,
      ratingAvg: row.seller_rating_avg === null ? 0 : Number(row.seller_rating_avg),
      ratingCount: Number(row.seller_rating_count),
      soldCount: Number(row.seller_sold_count),
    },
    isOwner,
    favoriteId: row.favorite_id || null,
    myOffer,
    myTransactionId,
    hasRunningTransaction: running > 0,
  };
}

/** GET /products/{id} (REQ-SRC-05, REQ-SRC-06) */
async function detail(req, res) {
  const id = Number(req.params.id);
  const data = await buildDetail(id, req.user);
  if (!data) throw new AppError(404, 'Barang tidak ditemukan atau tidak tersedia.');
  if (!data.isOwner) {
    // updated_at = updated_at mencegah kolom ON UPDATE ikut berubah hanya karena dilihat
    await pool.execute('UPDATE products SET view_count = view_count + 1, updated_at = updated_at WHERE id = ?', [id]);
    data.viewCount += 1;
  }
  return ok(res, data);
}

async function ensureActiveCategory(categoryId) {
  const [rows] = await pool.execute('SELECT id, is_active FROM categories WHERE id = ? LIMIT 1', [categoryId]);
  if (!rows[0] || !rows[0].is_active) {
    throw new AppError(422, 'Kategori tidak tersedia.', { categoryId: 'Pilih kategori yang tersedia.' });
  }
}

function productFields(body) {
  return {
    title: str(body.title),
    categoryId: int(body.categoryId),
    condition: str(body.condition),
    price: int(body.price),
    isNegotiable: toBool(body.isNegotiable) ? 1 : 0,
    description: str(body.description),
    cityName: str(body.cityName),
  };
}

/** POST /products — multipart: field iklan + 1–5 file "images" (REQ-PRD-01, REQ-PRD-02) */
async function create(req, res) {
  const files = req.files || [];
  const errors = validateProduct(req.body);
  if (files.length < 1 || files.length > MAX_IMAGES) errors.images = 'Unggah 1–5 foto barang.';
  if (hasErrors(errors)) throw new AppError(422, 'Data iklan tidak valid.', errors);
  const f = productFields(req.body);
  await ensureActiveCategory(f.categoryId);

  const id = await withTransaction(async (conn) => {
    const [result] = await conn.execute(
      `INSERT INTO products (seller_id, category_id, title, description, price, \`condition\`, is_negotiable, city_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, f.categoryId, f.title, f.description, f.price, f.condition, f.isNegotiable, f.cityName]
    );
    for (let i = 0; i < files.length; i += 1) {
      await conn.execute('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)', [
        result.insertId,
        publicPath('products', files[i]),
        i,
      ]);
    }
    return result.insertId;
  });
  return created(res, await buildDetail(id, req.user), 'Iklan berhasil dipasang.');
}

/**
 * PUT /products/{id} — multipart (REQ-PRD-04).
 * Field "imageOrder" berisi JSON urutan foto akhir, misalnya ["id:12","new:0","id:15"]:
 * "id:<n>" = foto lama yang dipertahankan, "new:<i>" = file ke-i pada field "images".
 * Foto lama yang tidak disebut akan dihapus.
 */
async function update(req, res) {
  const id = Number(req.params.id);
  const product = await productModel.findRaw(null, id);
  if (!product || product.seller_id !== req.user.id) throw new AppError(404, 'Barang tidak ditemukan.');
  if (product.status === 'blocked') {
    throw new AppError(409, `Iklan diblokir admin dan tidak dapat diubah. Alasan: ${product.block_reason || '-'}`);
  }
  if (!['active', 'archived'].includes(product.status)) {
    throw new AppError(409, 'Hanya iklan berstatus Aktif atau Diarsipkan yang dapat diubah.');
  }

  const files = req.files || [];
  const existing = await productModel.images(null, id);
  let order;
  try {
    order = req.body.imageOrder ? JSON.parse(req.body.imageOrder) : null;
  } catch (e) {
    order = null;
  }
  if (!Array.isArray(order)) {
    order = [...existing.map((img) => `id:${img.id}`), ...files.map((_, i) => `new:${i}`)];
  }
  const existingIds = new Set(existing.map((img) => img.id));
  const finalImages = [];
  for (const token of order) {
    const [kind, value] = String(token).split(':');
    if (kind === 'id' && existingIds.has(Number(value))) finalImages.push({ keepId: Number(value) });
    if (kind === 'new' && files[Number(value)]) finalImages.push({ file: files[Number(value)] });
  }

  const errors = validateProduct(req.body);
  if (finalImages.length < 1 || finalImages.length > MAX_IMAGES) errors.images = 'Iklan harus memiliki 1–5 foto.';
  if (hasErrors(errors)) throw new AppError(422, 'Data iklan tidak valid.', errors);
  const f = productFields(req.body);
  if (f.categoryId !== product.category_id) await ensureActiveCategory(f.categoryId);

  const keptIds = new Set(finalImages.filter((i) => i.keepId).map((i) => i.keepId));
  const removed = existing.filter((img) => !keptIds.has(img.id));
  const priceChanged = Number(product.price) !== f.price;

  await withTransaction(async (conn) => {
    await conn.execute(
      `UPDATE products SET category_id = ?, title = ?, description = ?, price = ?, \`condition\` = ?, is_negotiable = ?,
         city_name = ? WHERE id = ?`,
      [f.categoryId, f.title, f.description, f.price, f.condition, f.isNegotiable, f.cityName, id]
    );
    for (const img of removed) await conn.execute('DELETE FROM product_images WHERE id = ?', [img.id]);
    for (let i = 0; i < finalImages.length; i += 1) {
      const item = finalImages[i];
      if (item.keepId) {
        await conn.execute('UPDATE product_images SET sort_order = ? WHERE id = ?', [i, item.keepId]);
      } else {
        await conn.execute('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)', [
          id,
          publicPath('products', item.file),
          i,
        ]);
      }
    }
    if (priceChanged) {
      // Pengguna yang memfavoritkan barang diberi tahu harga terbaru (REQ-FAV-02)
      const watchers = await productModel.favoritedBy(conn, id);
      for (const userId of watchers) {
        await notify(conn, userId, {
          type: 'price_changed',
          title: 'Harga barang favorit berubah',
          body: `${f.title} sekarang ${rupiah(f.price)}.`,
          refType: 'product',
          refId: id,
        });
      }
    }
  });
  // Setelah commit: foto yang dihapus dari iklan dan file baru yang tidak dipakai dihapus dari disk
  removed.forEach((img) => removeUpload(img.image_url));
  const usedFiles = new Set(finalImages.filter((i) => i.file).map((i) => i.file));
  files.filter((file) => !usedFiles.has(file)).forEach((file) => removeUpload(publicPath('products', file)));
  return ok(res, await buildDetail(id, req.user), 'Perubahan iklan disimpan.');
}

/** PATCH /products/{id}/archive {archived: true|false} (REQ-PRD-05) */
async function archive(req, res) {
  const id = Number(req.params.id);
  const product = await productModel.findRaw(null, id);
  if (!product || product.seller_id !== req.user.id) throw new AppError(404, 'Barang tidak ditemukan.');
  const archived = toBool(req.body.archived);

  if (archived) {
    if (product.status !== 'active') throw new AppError(409, 'Hanya iklan Aktif yang dapat diarsipkan.');
    if ((await productModel.countRunningTransactions(null, id)) > 0) {
      throw new AppError(409, 'Iklan memiliki transaksi berjalan dan tidak dapat diarsipkan.');
    }
    await pool.execute("UPDATE products SET status = 'archived' WHERE id = ?", [id]);
  } else {
    if (product.status !== 'archived') throw new AppError(409, 'Iklan tidak sedang diarsipkan.');
    await pool.execute("UPDATE products SET status = 'active' WHERE id = ?", [id]);
  }
  return ok(res, await buildDetail(id, req.user), archived ? 'Iklan diarsipkan.' : 'Iklan diaktifkan kembali.');
}

/** DELETE /products/{id} — soft delete (REQ-PRD-06) */
async function remove(req, res) {
  const id = Number(req.params.id);
  const product = await productModel.findRaw(null, id);
  if (!product || product.seller_id !== req.user.id) throw new AppError(404, 'Barang tidak ditemukan.');
  if ((await productModel.countRunningTransactions(null, id)) > 0) {
    throw new AppError(409, 'Iklan memiliki transaksi berjalan (menunggu, dikonfirmasi, atau serah terima) dan tidak dapat dihapus.');
  }
  await withTransaction(async (conn) => {
    await conn.execute('UPDATE products SET deleted_at = NOW() WHERE id = ?', [id]);
    await offerModel.closeActiveOffersForProduct(conn, id, {
      status: 'cancelled',
      systemMessage: 'Iklan dihapus oleh penjual.',
      includeAccepted: true,
    });
  });
  return ok(res, null, 'Iklan berhasil dihapus.');
}

module.exports = { search, mine, detail, create, update, archive, remove, buildDetail };
