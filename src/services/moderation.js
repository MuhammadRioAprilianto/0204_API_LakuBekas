/**
 * Aksi moderasi Admin yang dipakai bersama oleh laporan (REQ-RPT-06) dan menu Admin (REQ-ADM-03).
 * Semua fungsi menerima koneksi transaksi agar perubahan berjalan atomik.
 */
const { notify } = require('../utils/notify');
const userModel = require('../models/user.model');
const offerModel = require('../models/offer.model');
const trxModel = require('../models/transaction.model');

/** Memblokir iklan: hilang dari pencarian, penawaran aktif ditutup, transaksi yang belum diserahkan dibatalkan. */
async function blockProduct(conn, product, reason) {
  await conn.execute("UPDATE products SET status = 'blocked', block_reason = ? WHERE id = ?", [reason, product.id]);
  await offerModel.closeActiveOffersForProduct(conn, product.id, {
    status: 'cancelled',
    systemMessage: 'Iklan diblokir oleh admin.',
    includeAccepted: true,
  });
  await trxModel.cancelRunningForProduct(conn, product.id, 'Iklan diblokir oleh admin.');
  await notify(conn, product.seller_id, {
    type: 'product_blocked',
    title: 'Iklan diblokir admin',
    body: `${product.title}: ${reason}`,
    refType: 'product',
    refId: product.id,
  });
}

/** Membuka blokir: kembali Aktif, atau Dipesan bila masih ada transaksi Serah Terima. */
async function unblockProduct(conn, product) {
  const [[{ total }]] = await conn.execute(
    "SELECT COUNT(*) AS total FROM transactions WHERE product_id = ? AND status = 'handover'",
    [product.id]
  );
  const status = Number(total) > 0 ? 'reserved' : 'active';
  await conn.execute('UPDATE products SET status = ?, block_reason = NULL WHERE id = ?', [status, product.id]);
  await notify(conn, product.seller_id, {
    type: 'product_unblocked',
    title: 'Blokir iklan dibuka',
    body: `${product.title} kembali dapat dilihat pembeli.`,
    refType: 'product',
    refId: product.id,
  });
}

/** Menangguhkan akun Member dan mencabut seluruh refresh token-nya (REQ-RPT-06). */
async function suspendUser(conn, userId, reason) {
  await userModel.setStatus(conn, userId, 'suspended', reason);
  await conn.execute('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL', [userId]);
}

async function activateUser(conn, userId) {
  await userModel.setStatus(conn, userId, 'active', null);
  await notify(conn, userId, {
    type: 'account_activated',
    title: 'Akun aktif kembali',
    body: 'Akunmu telah diaktifkan kembali oleh admin.',
  });
}

module.exports = { blockProduct, unblockProduct, suspendUser, activateUser };
