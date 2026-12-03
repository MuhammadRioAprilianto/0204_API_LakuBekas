const pool = require('../config/db');
const { withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateOffer, hasErrors, str, int } = require('../utils/validators');
const { parsePage, pageMeta, limitClause, likePattern } = require('../utils/pagination');
const { notify } = require('../utils/notify');
const { rupiah, bool } = require('../utils/format');
const offerModel = require('../models/offer.model');
const productModel = require('../models/product.model');

const STATUSES = ['pending', 'countered', 'accepted', 'rejected', 'cancelled', 'expired'];
const MESSAGE_MAX = 500; // REQ-OFR-08
const OPEN_FOR_CHAT = ['pending', 'countered', 'accepted'];

const OFFER_SELECT = `SELECT o.*, p.title AS product_title, p.price AS product_price, p.status AS product_status,
    p.is_negotiable AS product_negotiable,
    (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1)
      AS thumbnail_url,
    b.name AS buyer_name, b.avatar_url AS buyer_avatar_url, s.name AS seller_name, s.avatar_url AS seller_avatar_url,
    (SELECT m.message FROM offer_messages m WHERE m.offer_id = o.id ORDER BY m.id DESC LIMIT 1) AS last_message,
    (SELECT t.id FROM transactions t WHERE t.offer_id = o.id AND t.status <> 'cancelled' ORDER BY t.id DESC LIMIT 1)
      AS transaction_id
  FROM offers o
  JOIN products p ON p.id = o.product_id
  JOIN users b ON b.id = o.buyer_id
  JOIN users s ON s.id = o.seller_id`;

const num = (v) => (v === null || v === undefined ? null : Number(v));

function toOffer(row, viewerId) {
  const role = row.buyer_id === viewerId ? 'buyer' : 'seller';
  return {
    id: row.id,
    status: row.status,
    role,
    offeredPrice: Number(row.offered_price),
    counterPrice: num(row.counter_price),
    finalPrice: num(row.final_price),
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    product: {
      id: row.product_id,
      title: row.product_title,
      price: Number(row.product_price),
      status: row.product_status,
      isNegotiable: bool(row.product_negotiable),
      thumbnailUrl: row.thumbnail_url,
    },
    counterpart:
      role === 'buyer'
        ? { id: row.seller_id, name: row.seller_name, avatarUrl: row.seller_avatar_url }
        : { id: row.buyer_id, name: row.buyer_name, avatarUrl: row.buyer_avatar_url },
    lastMessage: row.last_message,
    transactionId: row.transaction_id || null,
  };
}

/** Mengambil penawaran beserta data tampilan; hanya pembeli/penjual terkait (REQ-ROLE-05). */
async function findForUser(id, userId) {
  const [rows] = await pool.execute(`${OFFER_SELECT} WHERE o.id = ? AND (o.buyer_id = ? OR o.seller_id = ?) LIMIT 1`, [
    id,
    userId,
    userId,
  ]);
  if (!rows[0]) throw new AppError(404, 'Penawaran tidak ditemukan.');
  return rows[0];
}

/** GET /offers?role=buyer|seller&status=&q= (REQ-OFR-04, REQ-OFR-07) */
async function list(req, res) {
  await offerModel.expireOverdue();
  const page = parsePage(req.query);
  const me = req.user.id;
  const where = [];
  const params = [];
  const role = req.query.role;
  if (role === 'buyer') {
    where.push('o.buyer_id = ?');
    params.push(me);
  } else if (role === 'seller') {
    where.push('o.seller_id = ?');
    params.push(me);
  } else {
    where.push('(o.buyer_id = ? OR o.seller_id = ?)');
    params.push(me, me);
  }
  const statuses = str(req.query.status)
    .split(',')
    .filter((s) => STATUSES.includes(s));
  if (statuses.length) {
    where.push(`o.status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }
  if (str(req.query.q)) {
    // Cari judul barang atau nama pihak lawan
    const like = likePattern(req.query.q);
    const counterpart = role === 'buyer' ? 's.name LIKE ?' : role === 'seller' ? 'b.name LIKE ?' : '(s.name LIKE ? OR b.name LIKE ?)';
    where.push(`(p.title LIKE ? OR ${counterpart})`);
    params.push(like, like);
    if (!role || (role !== 'buyer' && role !== 'seller')) params.push(like);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM offers o JOIN products p ON p.id = o.product_id JOIN users b ON b.id = o.buyer_id
     JOIN users s ON s.id = o.seller_id WHERE ${whereSql}`,
    params
  );
  const [rows] = await pool.execute(`${OFFER_SELECT} WHERE ${whereSql} ORDER BY o.updated_at DESC${limitClause(page)}`, params);
  return ok(res, rows.map((r) => toOffer(r, me)), 'Berhasil', 200, pageMeta(page, total));
}

/** GET /offers/{id} */
async function detail(req, res) {
  await offerModel.expireOverdue();
  const row = await findForUser(Number(req.params.id), req.user.id);
  return ok(res, toOffer(row, req.user.id));
}

/** POST /offers {productId, offeredPrice, message?} (REQ-OFR-01..03) */
async function create(req, res) {
  const productId = int(req.body.productId);
  const product = Number.isInteger(productId) ? await productModel.findRaw(null, productId) : null;
  if (!product) throw new AppError(404, 'Barang tidak ditemukan.');
  if (product.seller_id === req.user.id) throw new AppError(409, 'Tidak dapat menawar barang milik sendiri.');
  if (product.status !== 'active') throw new AppError(409, 'Barang sudah tidak tersedia untuk ditawar.');
  if (!product.is_negotiable) throw new AppError(409, 'Barang ini tidak bisa ditawar. Gunakan tombol Beli.');

  const errors = validateOffer(req.body, Number(product.price));
  if (hasErrors(errors)) throw new AppError(422, 'Data penawaran tidak valid.', errors);

  const [active] = await pool.execute(
    "SELECT id FROM offers WHERE product_id = ? AND buyer_id = ? AND status IN ('pending','countered','accepted') LIMIT 1",
    [productId, req.user.id]
  );
  if (active[0]) {
    throw new AppError(409, 'Kamu masih memiliki penawaran aktif untuk barang ini.', { offerId: String(active[0].id) });
  }

  const price = int(req.body.offeredPrice);
  const message = str(req.body.message);
  const offerId = await withTransaction(async (conn) => {
    const [result] = await conn.execute(
      'INSERT INTO offers (product_id, buyer_id, seller_id, offered_price, expires_at) VALUES (?, ?, ?, ?, ?)',
      [productId, req.user.id, product.seller_id, price, offerModel.hoursFromNow(offerModel.PENDING_HOURS)]
    );
    const id = result.insertId;
    await offerModel.addMessage(conn, id, null, `${req.user.name} menawar ${rupiah(price)}.`, true);
    if (message) await offerModel.addMessage(conn, id, req.user.id, message);
    await notify(conn, product.seller_id, {
      type: 'offer_new',
      title: 'Penawaran baru',
      body: `${req.user.name} menawar ${product.title} seharga ${rupiah(price)}.`,
      refType: 'offer',
      refId: id,
    });
    return id;
  });
  return created(res, toOffer(await findForUser(offerId, req.user.id), req.user.id), 'Penawaran terkirim.');
}

/**
 * PUT /offers/{id} {offeredPrice, message?} (REQ-OFR-05, pembeli)
 * - Menunggu: mengubah harga tawaran
 * - Ditawar Balik: tawar ulang, status kembali Menunggu
 */
async function update(req, res) {
  const id = Number(req.params.id);
  const offer = await offerModel.findById(null, id);
  if (!offer || offer.buyer_id !== req.user.id) throw new AppError(404, 'Penawaran tidak ditemukan.');
  if (!['pending', 'countered'].includes(offer.status)) {
    throw new AppError(409, 'Penawaran ini sudah tidak dapat diubah.');
  }
  const product = await productModel.findRaw(null, offer.product_id);
  if (!product || product.status !== 'active') throw new AppError(409, 'Barang sudah tidak tersedia.');
  const errors = validateOffer(req.body, Number(product.price));
  if (hasErrors(errors)) throw new AppError(422, 'Data penawaran tidak valid.', errors);

  const price = int(req.body.offeredPrice);
  const message = str(req.body.message);
  const isReoffer = offer.status === 'countered';
  await withTransaction(async (conn) => {
    await conn.execute(
      "UPDATE offers SET offered_price = ?, counter_price = NULL, status = 'pending', expires_at = ? WHERE id = ?",
      [price, offerModel.hoursFromNow(offerModel.PENDING_HOURS), id]
    );
    const text = isReoffer ? `${req.user.name} menawar ulang ${rupiah(price)}.` : `${req.user.name} mengubah tawaran menjadi ${rupiah(price)}.`;
    await offerModel.addMessage(conn, id, null, text, true);
    if (message) await offerModel.addMessage(conn, id, req.user.id, message);
    await notify(conn, offer.seller_id, {
      type: isReoffer ? 'offer_reoffer' : 'offer_updated',
      title: isReoffer ? 'Tawar ulang dari pembeli' : 'Harga tawaran diubah',
      body: `${product.title}: ${text}`,
      refType: 'offer',
      refId: id,
    });
  });
  return ok(res, toOffer(await findForUser(id, req.user.id), req.user.id), 'Penawaran diperbarui.');
}

/** DELETE /offers/{id} — pembeli membatalkan (REQ-OFR-06); data tetap disimpan sebagai riwayat */
async function cancel(req, res) {
  const id = Number(req.params.id);
  const offer = await offerModel.findById(null, id);
  if (!offer || offer.buyer_id !== req.user.id) throw new AppError(404, 'Penawaran tidak ditemukan.');
  if (!['pending', 'countered'].includes(offer.status)) {
    throw new AppError(409, 'Hanya penawaran Menunggu atau Ditawar Balik yang dapat dibatalkan.');
  }
  await withTransaction(async (conn) => {
    await conn.execute("UPDATE offers SET status = 'cancelled', expires_at = NULL WHERE id = ?", [id]);
    await offerModel.addMessage(conn, id, null, `${req.user.name} membatalkan penawaran.`, true);
    await notify(conn, offer.seller_id, {
      type: 'offer_cancelled',
      title: 'Penawaran dibatalkan',
      body: `${req.user.name} membatalkan penawarannya.`,
      refType: 'offer',
      refId: id,
    });
  });
  return ok(res, toOffer(await findForUser(id, req.user.id), req.user.id), 'Penawaran dibatalkan.');
}

/**
 * PATCH /offers/{id}/respond {action: accept|reject|counter, counterPrice?} (REQ-OFR-05, Gambar B.2)
 * - Penjual pada status Menunggu: terima, tolak, atau tawar balik
 * - Pembeli pada status Ditawar Balik: terima atau tolak
 */
async function respond(req, res) {
  const id = Number(req.params.id);
  const offer = await offerModel.findById(null, id);
  if (!offer || (offer.buyer_id !== req.user.id && offer.seller_id !== req.user.id)) {
    throw new AppError(404, 'Penawaran tidak ditemukan.');
  }
  const isSeller = offer.seller_id === req.user.id;
  const action = str(req.body.action);
  const product = await productModel.findRaw(null, offer.product_id);
  if (!product) throw new AppError(409, 'Barang sudah tidak tersedia.');

  let update;
  if (isSeller && offer.status === 'pending' && action === 'accept') {
    if (product.status !== 'active') throw new AppError(409, 'Barang sudah tidak tersedia.');
    update = {
      sql: "UPDATE offers SET status = 'accepted', final_price = offered_price, expires_at = ? WHERE id = ?",
      params: [offerModel.hoursFromNow(offerModel.ACCEPTED_HOURS), id],
      text: `${req.user.name} menerima tawaran ${rupiah(offer.offered_price)}.`,
      notifyUser: offer.buyer_id,
      title: 'Tawaranmu diterima',
      message: 'Penawaran diterima.',
    };
  } else if (isSeller && offer.status === 'pending' && action === 'reject') {
    update = {
      sql: "UPDATE offers SET status = 'rejected', expires_at = NULL WHERE id = ?",
      params: [id],
      text: `${req.user.name} menolak tawaran.`,
      notifyUser: offer.buyer_id,
      title: 'Tawaranmu ditolak',
      message: 'Penawaran ditolak.',
    };
  } else if (isSeller && offer.status === 'pending' && action === 'counter') {
    const counter = int(req.body.counterPrice);
    if (!Number.isInteger(counter) || counter <= Number(offer.offered_price) || counter >= Number(product.price)) {
      throw new AppError(422, 'Harga tawar balik tidak valid.', {
        counterPrice: `Harga tawar balik harus di atas ${rupiah(offer.offered_price)} dan di bawah ${rupiah(product.price)}.`,
      });
    }
    update = {
      sql: "UPDATE offers SET status = 'countered', counter_price = ?, expires_at = NULL WHERE id = ?",
      params: [counter, id],
      text: `${req.user.name} menawar balik ${rupiah(counter)}.`,
      notifyUser: offer.buyer_id,
      title: 'Penjual menawar balik',
      message: 'Tawar balik terkirim.',
    };
  } else if (!isSeller && offer.status === 'countered' && action === 'accept') {
    if (product.status !== 'active') throw new AppError(409, 'Barang sudah tidak tersedia.');
    update = {
      sql: "UPDATE offers SET status = 'accepted', final_price = counter_price, expires_at = ? WHERE id = ?",
      params: [offerModel.hoursFromNow(offerModel.ACCEPTED_HOURS), id],
      text: `${req.user.name} menerima tawar balik ${rupiah(offer.counter_price)}.`,
      notifyUser: offer.seller_id,
      title: 'Tawar balik diterima',
      message: 'Tawar balik diterima. Lanjutkan ke transaksi.',
    };
  } else if (!isSeller && offer.status === 'countered' && action === 'reject') {
    update = {
      sql: "UPDATE offers SET status = 'rejected', expires_at = NULL WHERE id = ?",
      params: [id],
      text: `${req.user.name} menolak tawar balik.`,
      notifyUser: offer.seller_id,
      title: 'Tawar balik ditolak',
      message: 'Tawar balik ditolak.',
    };
  } else {
    throw new AppError(409, 'Aksi tidak sesuai dengan status penawaran.');
  }

  await withTransaction(async (conn) => {
    await conn.execute(update.sql, update.params);
    await offerModel.addMessage(conn, id, null, update.text, true);
    await notify(conn, update.notifyUser, {
      type: `offer_${action}`,
      title: update.title,
      body: `${product.title}: ${update.text}`,
      refType: 'offer',
      refId: id,
    });
  });
  return ok(res, toOffer(await findForUser(id, req.user.id), req.user.id), update.message);
}

function toMessage(row, viewerId) {
  return {
    id: row.id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    message: row.message,
    isSystem: bool(row.is_system),
    isMine: row.sender_id === viewerId,
    createdAt: row.created_at,
  };
}

/** GET /offers/{id}/messages — thread negosiasi (REQ-OFR-08) */
async function messages(req, res) {
  const id = Number(req.params.id);
  await findForUser(id, req.user.id);
  await pool.execute('UPDATE offer_messages SET read_at = NOW() WHERE offer_id = ? AND sender_id <> ? AND read_at IS NULL', [
    id,
    req.user.id,
  ]);
  const [rows] = await pool.execute(
    `SELECT m.*, u.name AS sender_name FROM offer_messages m LEFT JOIN users u ON u.id = m.sender_id
     WHERE m.offer_id = ? ORDER BY m.id ASC`,
    [id]
  );
  return ok(res, rows.map((r) => toMessage(r, req.user.id)));
}

/** POST /offers/{id}/messages {message} — selama penawaran belum berstatus akhir */
async function sendMessage(req, res) {
  const id = Number(req.params.id);
  const offer = await findForUser(id, req.user.id);
  if (!OPEN_FOR_CHAT.includes(offer.status)) throw new AppError(409, 'Penawaran sudah selesai, pesan tidak dapat dikirim.');
  const message = str(req.body.message);
  if (message.length < 1 || message.length > MESSAGE_MAX) {
    throw new AppError(422, 'Pesan harus 1–500 karakter.', { message: 'Pesan harus 1–500 karakter.' });
  }
  await offerModel.addMessage(pool, id, req.user.id, message);
  const counterpartId = offer.buyer_id === req.user.id ? offer.seller_id : offer.buyer_id;
  await notify(pool, counterpartId, {
    type: 'offer_message',
    title: `Pesan dari ${req.user.name}`,
    body: message,
    refType: 'offer',
    refId: id,
  });
  const [rows] = await pool.execute(
    `SELECT m.*, u.name AS sender_name FROM offer_messages m LEFT JOIN users u ON u.id = m.sender_id
     WHERE m.offer_id = ? ORDER BY m.id DESC LIMIT 1`,
    [id]
  );
  return created(res, toMessage(rows[0], req.user.id), 'Pesan terkirim.');
}

module.exports = { list, detail, create, update, cancel, respond, messages, sendMessage };
