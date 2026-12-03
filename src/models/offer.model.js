const pool = require('../config/db');
const { notify } = require('../utils/notify');

/** Status penawaran yang masih aktif (REQ-OFR-03). */
const ACTIVE_STATUSES = "('pending','countered')";

const PENDING_HOURS = 72; // REQ-OFR-09: Menunggu tanpa respons
const ACCEPTED_HOURS = 48; // REQ-OFR-09: Diterima tanpa transaksi

const hoursFromNow = (hours) => new Date(Date.now() + hours * 60 * 60 * 1000);

async function addMessage(db, offerId, senderId, message, isSystem = false) {
  await (db || pool).execute('INSERT INTO offer_messages (offer_id, sender_id, message, is_system) VALUES (?, ?, ?, ?)', [
    offerId,
    isSystem ? null : senderId,
    message.slice(0, 500),
    isSystem ? 1 : 0,
  ]);
}

async function findById(db, id) {
  const [rows] = await (db || pool).execute('SELECT * FROM offers WHERE id = ? LIMIT 1', [id]);
  return rows[0] || null;
}

/**
 * Menolak/membatalkan seluruh penawaran aktif pada suatu barang, kecuali [exceptOfferId].
 * Dipakai saat transaksi dikonfirmasi (REQ-OFR-10), iklan dihapus, atau iklan diblokir.
 */
async function closeActiveOffersForProduct(db, productId, { status, systemMessage, exceptOfferId = 0, includeAccepted = false }) {
  const statuses = includeAccepted ? "('pending','countered','accepted')" : ACTIVE_STATUSES;
  const [rows] = await db.execute(
    `SELECT o.id, o.buyer_id, p.title FROM offers o JOIN products p ON p.id = o.product_id
     WHERE o.product_id = ? AND o.id <> ? AND o.status IN ${statuses}`,
    [productId, exceptOfferId]
  );
  for (const row of rows) {
    await db.execute('UPDATE offers SET status = ?, expires_at = NULL WHERE id = ?', [status, row.id]);
    await addMessage(db, row.id, null, systemMessage, true);
    await notify(db, row.buyer_id, {
      type: 'offer_closed',
      title: status === 'rejected' ? 'Penawaran ditolak' : 'Penawaran dibatalkan',
      body: `${row.title}: ${systemMessage}`,
      refType: 'offer',
      refId: row.id,
    });
  }
  return rows.length;
}

/**
 * REQ-OFR-09: mengubah penawaran menjadi Kedaluwarsa.
 * - Menunggu (pending) lebih dari 72 jam tanpa respons penjual
 * - Diterima (accepted) lebih dari 48 jam tanpa transaksi yang berjalan/selesai
 * Dijalankan berkala oleh server.js dan sebelum daftar/detail penawaran dibaca.
 */
async function expireOverdue() {
  const [rows] = await pool.execute(
    `SELECT o.id, o.buyer_id, o.seller_id, o.status, p.title FROM offers o JOIN products p ON p.id = o.product_id
     WHERE o.status IN ('pending','accepted') AND o.expires_at IS NOT NULL AND o.expires_at < NOW()
       AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.offer_id = o.id AND t.status <> 'cancelled')`
  );
  for (const row of rows) {
    await pool.execute("UPDATE offers SET status = 'expired' WHERE id = ? AND status = ?", [row.id, row.status]);
    const reason =
      row.status === 'pending'
        ? 'Penawaran kedaluwarsa karena tidak direspons dalam 72 jam.'
        : 'Penawaran kedaluwarsa karena tidak dilanjutkan ke transaksi dalam 48 jam.';
    await addMessage(pool, row.id, null, reason, true);
    await notify(pool, row.buyer_id, { type: 'offer_expired', title: 'Penawaran kedaluwarsa', body: `${row.title}: ${reason}`, refType: 'offer', refId: row.id });
  }
  return rows.length;
}

module.exports = { ACTIVE_STATUSES, PENDING_HOURS, ACCEPTED_HOURS, hoursFromNow, addMessage, findById, closeActiveOffersForProduct, expireOverdue };
