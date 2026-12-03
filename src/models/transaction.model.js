const pool = require('../config/db');
const { notify } = require('../utils/notify');

const TRX_SELECT = `SELECT t.*, p.title AS product_title, p.price AS product_price, p.status AS product_status,
    p.\`condition\` AS product_condition,
    (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1)
      AS thumbnail_url,
    b.name AS buyer_name, b.avatar_url AS buyer_avatar_url, b.phone AS buyer_phone,
    s.name AS seller_name, s.avatar_url AS seller_avatar_url, s.phone AS seller_phone,
    r.id AS review_id, r.rating AS review_rating, r.comment AS review_comment,
    r.created_at AS review_created_at, r.updated_at AS review_updated_at
  FROM transactions t
  JOIN products p ON p.id = t.product_id
  JOIN users b ON b.id = t.buyer_id
  JOIN users s ON s.id = t.seller_id
  LEFT JOIN reviews r ON r.transaction_id = t.id`;

const REVIEW_EDIT_DAYS = 7; // REQ-REV-03

/** Status yang membuka nomor HP pihak lawan (NFR-SEC-07). */
const PHONE_VISIBLE = ['confirmed', 'handover', 'completed'];

function canEditReview(createdAt) {
  return new Date(createdAt).getTime() > Date.now() - REVIEW_EDIT_DAYS * 24 * 60 * 60 * 1000;
}

function toTransaction(row, viewerId) {
  const role = row.buyer_id === viewerId ? 'buyer' : 'seller';
  const showPhone = PHONE_VISIBLE.includes(row.status);
  const counterpart =
    role === 'buyer'
      ? { id: row.seller_id, name: row.seller_name, avatarUrl: row.seller_avatar_url, phone: showPhone ? row.seller_phone : null }
      : { id: row.buyer_id, name: row.buyer_name, avatarUrl: row.buyer_avatar_url, phone: showPhone ? row.buyer_phone : null };
  return {
    id: row.id,
    code: row.code,
    status: row.status,
    role,
    finalPrice: Number(row.final_price),
    handoverMethod: row.handover_method,
    paymentMethod: row.payment_method,
    meetingTime: row.meeting_time,
    note: row.note,
    addressId: row.address_id,
    addressSnapshot: row.address_snapshot,
    paymentProofUrl: row.payment_proof_url,
    cancelReason: row.cancel_reason,
    cancelledBy: row.cancelled_by,
    cancelledByMe: row.cancelled_by === viewerId,
    offerId: row.offer_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    product: {
      id: row.product_id,
      title: row.product_title,
      price: Number(row.product_price),
      status: row.product_status,
      condition: row.product_condition,
      thumbnailUrl: row.thumbnail_url,
    },
    counterpart,
    buyer: { id: row.buyer_id, name: row.buyer_name },
    seller: { id: row.seller_id, name: row.seller_name },
    review: row.review_id
      ? {
          id: row.review_id,
          rating: row.review_rating,
          comment: row.review_comment,
          createdAt: row.review_created_at,
          updatedAt: row.review_updated_at,
          canEdit: role === 'buyer' && canEditReview(row.review_created_at),
        }
      : null,
  };
}

async function findRaw(db, id) {
  const [rows] = await (db || pool).execute('SELECT * FROM transactions WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
}

/**
 * Riwayat status transaksi (REQ-TRX-04). Setiap perubahan status selalu mengirim tepat satu notifikasi
 * ke pihak lawan (REQ-TRX-09), sehingga riwayat dibaca dari notifikasi bertipe trx_* untuk transaksi ini.
 */
async function history(id) {
  const [rows] = await pool.execute(
    `SELECT type, title, created_at FROM notifications
     WHERE ref_type = 'transaction' AND ref_id = ? AND type LIKE 'trx\\_%' ORDER BY created_at ASC, id ASC`,
    [id]
  );
  const items = [];
  for (const row of rows) {
    const last = items[items.length - 1];
    // Satu peristiwa yang dikirim ke dua pihak (misalnya dibatalkan sistem) cukup tampil sekali
    if (last && last.type === row.type && Math.abs(new Date(last.createdAt) - new Date(row.created_at)) < 5000) continue;
    items.push({ type: row.type, title: row.title, createdAt: row.created_at });
  }
  return items;
}

/**
 * Membatalkan transaksi berjalan (waiting/confirmed) pada suatu barang, misalnya karena iklan diblokir Admin.
 * cancelled_by NULL menandakan dibatalkan oleh sistem.
 */
async function cancelRunningForProduct(db, productId, reason) {
  const [rows] = await db.execute(
    "SELECT id, buyer_id, seller_id, code FROM transactions WHERE product_id = ? AND status IN ('waiting','confirmed')",
    [productId]
  );
  for (const row of rows) {
    await db.execute("UPDATE transactions SET status = 'cancelled', cancel_reason = ?, cancelled_by = NULL WHERE id = ?", [
      reason,
      row.id,
    ]);
    for (const userId of [row.buyer_id, row.seller_id]) {
      await notify(db, userId, {
        type: 'trx_cancelled',
        title: 'Transaksi dibatalkan',
        body: `${row.code}: ${reason}`,
        refType: 'transaction',
        refId: row.id,
      });
    }
  }
  return rows.length;
}

module.exports = { TRX_SELECT, toTransaction, findRaw, history, cancelRunningForProduct, canEditReview };
