const pool = require('../config/db');

/**
 * Membuat notifikasi in-app (REQ-NTF-01).
 * ref_type + ref_id dipakai aplikasi untuk membuka halaman terkait (REQ-NTF-04):
 * offer, transaction, product, report.
 *
 * @param db pool atau koneksi transaksi (agar notifikasi ikut di-rollback bila gagal)
 */
async function notify(db, userId, { type, title, body, refType = null, refId = null }) {
  await (db || pool).execute(
    'INSERT INTO notifications (user_id, type, title, body, ref_type, ref_id) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, type, title.slice(0, 100), body.slice(0, 255), refType, refId]
  );
}

/** Mengirim notifikasi yang sama ke semua admin aktif (misalnya laporan baru). */
async function notifyAdmins(db, payload) {
  const [admins] = await (db || pool).execute("SELECT id FROM users WHERE role = 'admin' AND status = 'active'");
  for (const admin of admins) {
    await notify(db, admin.id, payload);
  }
}

module.exports = { notify, notifyAdmins };
