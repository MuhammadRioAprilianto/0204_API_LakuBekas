const pool = require('../config/db');
const { withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateTransaction, hasErrors, str, int } = require('../utils/validators');
const { parsePage, pageMeta, limitClause, likePattern } = require('../utils/pagination');
const { publicPath, removeUpload } = require('../middleware/upload');
const { notify } = require('../utils/notify');
const { rupiah } = require('../utils/format');
const mappers = require('../utils/mappers');
const trxModel = require('../models/transaction.model');
const productModel = require('../models/product.model');
const offerModel = require('../models/offer.model');

const STATUSES = ['waiting', 'confirmed', 'handover', 'completed', 'cancelled'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

async function findForUser(id, userId) {
  const [rows] = await pool.execute(`${trxModel.TRX_SELECT} WHERE t.id = ? AND (t.buyer_id = ? OR t.seller_id = ?) LIMIT 1`, [
    id,
    userId,
    userId,
  ]);
  if (!rows[0]) throw new AppError(404, 'Transaksi tidak ditemukan.');
  return rows[0];
}

async function detailPayload(id, userId) {
  const data = trxModel.toTransaction(await findForUser(id, userId), userId);
  data.history = await trxModel.history(id);
  return data;
}

async function findOwnedAddress(db, addressId, userId) {
  const [rows] = await db.execute('SELECT * FROM addresses WHERE id = ? AND user_id = ? LIMIT 1', [addressId, userId]);
  if (!rows[0]) throw new AppError(422, 'Alamat tidak valid.', { addressId: 'Pilih alamat dari Alamat Saya.' });
  return rows[0];
}

/** Tanggal hari ini (WIB) dalam format YYYYMMDD untuk kode transaksi. */
function todayWib() {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10).replace(/-/g, '');
}

/** GET /transactions?role=&status=&q=&date_from=&date_to= (REQ-TRX-04, REQ-TRX-08) */
async function list(req, res) {
  const page = parsePage(req.query);
  const me = req.user.id;
  const where = [];
  const params = [];
  if (req.query.role === 'buyer') {
    where.push('t.buyer_id = ?');
    params.push(me);
  } else if (req.query.role === 'seller') {
    where.push('t.seller_id = ?');
    params.push(me);
  } else {
    where.push('(t.buyer_id = ? OR t.seller_id = ?)');
    params.push(me, me);
  }
  const statuses = str(req.query.status)
    .split(',')
    .filter((s) => STATUSES.includes(s));
  if (statuses.length) {
    where.push(`t.status IN (${statuses.map(() => '?').join(',')})`);
    params.push(...statuses);
  }
  if (str(req.query.q)) {
    where.push('(t.code LIKE ? OR p.title LIKE ?)');
    params.push(likePattern(req.query.q), likePattern(req.query.q));
  }
  if (DATE_REGEX.test(str(req.query.date_from))) {
    where.push('t.created_at >= ?');
    params.push(`${req.query.date_from} 00:00:00`);
  }
  if (DATE_REGEX.test(str(req.query.date_to))) {
    where.push('t.created_at <= ?');
    params.push(`${req.query.date_to} 23:59:59`);
  }
  const whereSql = where.join(' AND ');
  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM transactions t JOIN products p ON p.id = t.product_id WHERE ${whereSql}`,
    params
  );
  const [rows] = await pool.execute(
    `${trxModel.TRX_SELECT} WHERE ${whereSql} ORDER BY t.created_at DESC${limitClause(page)}`,
    params
  );
  return ok(res, rows.map((r) => trxModel.toTransaction(r, me)), 'Berhasil', 200, pageMeta(page, total));
}

/** GET /transactions/{id} */
async function detail(req, res) {
  return ok(res, await detailPayload(Number(req.params.id), req.user.id));
}

/**
 * POST /transactions (REQ-TRX-01..03)
 * Dari penawaran Diterima: {offerId, ...} — harga final = harga kesepakatan.
 * Langsung "Beli": {productId, ...} — harga final = harga iklan.
 */
async function create(req, res) {
  const errors = validateTransaction(req.body);
  if (req.body.handoverMethod === 'shipping' && req.body.paymentMethod === 'cash') {
    errors.paymentMethod = 'Pembayaran tunai hanya untuk serah terima COD.';
  }
  if (hasErrors(errors)) throw new AppError(422, 'Data transaksi tidak valid.', errors);

  let product;
  let offer = null;
  let finalPrice;
  const offerId = int(req.body.offerId);
  if (Number.isInteger(offerId) && offerId > 0) {
    offer = await offerModel.findById(null, offerId);
    if (!offer || offer.buyer_id !== req.user.id) throw new AppError(404, 'Penawaran tidak ditemukan.');
    if (offer.status !== 'accepted') throw new AppError(409, 'Hanya penawaran berstatus Diterima yang dapat dilanjutkan.');
    product = await productModel.findRaw(null, offer.product_id);
    finalPrice = Number(offer.final_price);
  } else {
    const productId = int(req.body.productId);
    product = Number.isInteger(productId) ? await productModel.findRaw(null, productId) : null;
    finalPrice = product ? Number(product.price) : 0;
  }
  if (!product) throw new AppError(404, 'Barang tidak ditemukan.');
  if (product.seller_id === req.user.id) throw new AppError(409, 'Tidak dapat membeli barang milik sendiri.');
  if (product.status !== 'active') throw new AppError(409, 'Barang sudah tidak tersedia.');
  if ((await productModel.countRunningTransactions(null, product.id)) > 0) {
    throw new AppError(409, 'Barang sedang dalam transaksi dengan pembeli lain.');
  }
  const address = await findOwnedAddress(pool, int(req.body.addressId), req.user.id);

  const prefix = `LB-${todayWib()}-`;
  let trxId = null;
  for (let attempt = 0; attempt < 5 && !trxId; attempt += 1) {
    try {
      trxId = await withTransaction(async (conn) => {
        const [last] = await conn.execute(
          'SELECT code FROM transactions WHERE code LIKE ? ORDER BY code DESC LIMIT 1 FOR UPDATE',
          [`${prefix}%`]
        );
        const next = last[0] ? Number(last[0].code.slice(prefix.length)) + 1 : 1;
        const code = `${prefix}${String(next).padStart(4, '0')}`; // REQ-TRX-03: LB-YYYYMMDD-NNNN
        const [result] = await conn.execute(
          `INSERT INTO transactions (code, product_id, offer_id, buyer_id, seller_id, address_id, address_snapshot, final_price,
             handover_method, payment_method, meeting_time, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [code, product.id, offer ? offer.id : null, req.user.id, product.seller_id, address.id, mappers.addressSnapshot(address),
            finalPrice, req.body.handoverMethod, req.body.paymentMethod, new Date(req.body.meetingTime), str(req.body.note) || null]
        );
        await notify(conn, product.seller_id, {
          type: 'trx_created',
          title: 'Transaksi baru menunggu konfirmasi',
          body: `${code}: ${req.user.name} membeli ${product.title} seharga ${rupiah(finalPrice)}.`,
          refType: 'transaction',
          refId: result.insertId,
        });
        return result.insertId;
      });
    } catch (err) {
      if (err.code !== 'ER_DUP_ENTRY') throw err; // kode bentrok karena request bersamaan: coba lagi
    }
  }
  if (!trxId) throw new AppError(409, 'Gagal membuat kode transaksi, silakan coba lagi.');
  return created(res, await detailPayload(trxId, req.user.id), 'Transaksi dibuat. Menunggu konfirmasi penjual.');
}

/** PUT /transactions/{id} {addressId, meetingTime, note} — pembeli, selama Menunggu Konfirmasi (REQ-TRX-06) */
async function update(req, res) {
  const id = Number(req.params.id);
  const trx = await trxModel.findRaw(null, id);
  if (!trx || trx.buyer_id !== req.user.id) throw new AppError(404, 'Transaksi tidak ditemukan.');
  if (trx.status !== 'waiting') throw new AppError(409, 'Transaksi hanya dapat diubah selama Menunggu Konfirmasi.');
  const errors = validateTransaction(req.body, { partial: true });
  if (hasErrors(errors)) throw new AppError(422, 'Data transaksi tidak valid.', errors);
  const address = await findOwnedAddress(pool, int(req.body.addressId), req.user.id);

  await withTransaction(async (conn) => {
    await conn.execute('UPDATE transactions SET address_id = ?, address_snapshot = ?, meeting_time = ?, note = ? WHERE id = ?', [
      address.id,
      mappers.addressSnapshot(address),
      new Date(req.body.meetingTime),
      str(req.body.note) || null,
      id,
    ]);
    await notify(conn, trx.seller_id, {
      type: 'trx_updated',
      title: 'Detail transaksi diubah',
      body: `${trx.code}: pembeli mengubah jadwal, alamat, atau catatan.`,
      refType: 'transaction',
      refId: id,
    });
  });
  return ok(res, await detailPayload(id, req.user.id), 'Detail transaksi diperbarui.');
}

/**
 * PATCH /transactions/{id}/status {action} (REQ-TRX-05, Gambar B.3)
 * confirm (penjual): waiting → confirmed, barang → Dipesan, penawaran lain ditolak (REQ-OFR-10)
 * handover (penjual): confirmed → handover
 * complete (pembeli): handover → completed, barang → Terjual
 */
async function changeStatus(req, res) {
  const id = Number(req.params.id);
  const trx = await trxModel.findRaw(null, id);
  if (!trx || (trx.buyer_id !== req.user.id && trx.seller_id !== req.user.id)) {
    throw new AppError(404, 'Transaksi tidak ditemukan.');
  }
  const isSeller = trx.seller_id === req.user.id;
  const action = str(req.body.action);
  const product = await productModel.findRaw(null, trx.product_id);

  await withTransaction(async (conn) => {
    if (action === 'confirm' && isSeller && trx.status === 'waiting') {
      if (!product || product.status !== 'active') throw new AppError(409, 'Barang sudah tidak tersedia.');
      await conn.execute("UPDATE transactions SET status = 'confirmed' WHERE id = ?", [id]);
      await conn.execute("UPDATE products SET status = 'reserved' WHERE id = ?", [trx.product_id]);
      await offerModel.closeActiveOffersForProduct(conn, trx.product_id, {
        status: 'rejected',
        systemMessage: 'Barang sudah dipesan pembeli lain',
        exceptOfferId: trx.offer_id || 0,
        includeAccepted: true,
      });
      await notify(conn, trx.buyer_id, {
        type: 'trx_confirmed',
        title: 'Transaksi dikonfirmasi',
        body: `${trx.code}: penjual mengonfirmasi pesananmu.`,
        refType: 'transaction',
        refId: id,
      });
    } else if (action === 'handover' && isSeller && trx.status === 'confirmed') {
      await conn.execute("UPDATE transactions SET status = 'handover' WHERE id = ?", [id]);
      await notify(conn, trx.buyer_id, {
        type: 'trx_handover',
        title: 'Barang siap diserahkan',
        body: `${trx.code}: penjual menandai barang dikirim / siap bertemu.`,
        refType: 'transaction',
        refId: id,
      });
    } else if (action === 'complete' && !isSeller && trx.status === 'handover') {
      await conn.execute("UPDATE transactions SET status = 'completed' WHERE id = ?", [id]);
      await conn.execute("UPDATE products SET status = 'sold' WHERE id = ?", [trx.product_id]);
      await notify(conn, trx.seller_id, {
        type: 'trx_completed',
        title: 'Transaksi selesai',
        body: `${trx.code}: pembeli sudah menerima barang.`,
        refType: 'transaction',
        refId: id,
      });
    } else {
      throw new AppError(409, 'Perubahan status tidak sesuai alur transaksi atau bukan wewenangmu.');
    }
  });
  const messages = { confirm: 'Transaksi dikonfirmasi.', handover: 'Status diubah menjadi Serah Terima.', complete: 'Transaksi selesai. Jangan lupa beri ulasan.' };
  return ok(res, await detailPayload(id, req.user.id), messages[action]);
}

/** POST /transactions/{id}/payment-proof — multipart field "proof" (REQ-TRX-06) */
async function uploadPaymentProof(req, res) {
  const id = Number(req.params.id);
  const trx = await trxModel.findRaw(null, id);
  if (!trx || trx.buyer_id !== req.user.id) throw new AppError(404, 'Transaksi tidak ditemukan.');
  if (trx.payment_method !== 'transfer') throw new AppError(409, 'Bukti transfer hanya untuk pembayaran Transfer.');
  if (!['waiting', 'confirmed', 'handover'].includes(trx.status)) {
    throw new AppError(409, 'Bukti transfer tidak dapat diunggah pada status ini.');
  }
  if (!req.file) throw new AppError(422, 'Pilih foto bukti transfer.', { proof: 'Foto wajib dipilih.' });

  await withTransaction(async (conn) => {
    await conn.execute('UPDATE transactions SET payment_proof_url = ? WHERE id = ?', [publicPath('payments', req.file), id]);
    await notify(conn, trx.seller_id, {
      type: 'trx_payment_proof',
      title: 'Bukti transfer diunggah',
      body: `${trx.code}: pembeli mengunggah bukti transfer.`,
      refType: 'transaction',
      refId: id,
    });
  });
  if (trx.payment_proof_url) removeUpload(trx.payment_proof_url);
  return ok(res, await detailPayload(id, req.user.id), 'Bukti transfer berhasil diunggah.');
}

/** DELETE /transactions/{id} {reason} — pembatalan (REQ-TRX-07) */
async function cancel(req, res) {
  const id = Number(req.params.id);
  const trx = await trxModel.findRaw(null, id);
  if (!trx || (trx.buyer_id !== req.user.id && trx.seller_id !== req.user.id)) {
    throw new AppError(404, 'Transaksi tidak ditemukan.');
  }
  if (!['waiting', 'confirmed'].includes(trx.status)) {
    throw new AppError(409, 'Hanya transaksi Menunggu Konfirmasi atau Dikonfirmasi yang dapat dibatalkan.');
  }
  const reason = str(req.body && req.body.reason);
  if (reason.length < 5 || reason.length > 255) {
    throw new AppError(422, 'Alasan pembatalan harus 5–255 karakter.', { reason: 'Alasan pembatalan harus 5–255 karakter.' });
  }
  const counterpartId = trx.buyer_id === req.user.id ? trx.seller_id : trx.buyer_id;

  await withTransaction(async (conn) => {
    await conn.execute("UPDATE transactions SET status = 'cancelled', cancel_reason = ?, cancelled_by = ? WHERE id = ?", [
      reason,
      req.user.id,
      id,
    ]);
    // Barang kembali Aktif bila sebelumnya Dipesan karena transaksi ini (REQ-PRD-08)
    await conn.execute("UPDATE products SET status = 'active' WHERE id = ? AND status = 'reserved'", [trx.product_id]);
    await notify(conn, counterpartId, {
      type: 'trx_cancelled',
      title: 'Transaksi dibatalkan',
      body: `${trx.code}: ${req.user.name} membatalkan transaksi. Alasan: ${reason}`,
      refType: 'transaction',
      refId: id,
    });
  });
  return ok(res, await detailPayload(id, req.user.id), 'Transaksi dibatalkan.');
}

module.exports = { list, detail, create, update, changeStatus, uploadPaymentProof, cancel };
