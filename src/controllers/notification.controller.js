const pool = require('../config/db');
const AppError = require('../utils/AppError');
const { ok } = require('../utils/response');
const { parsePage, pageMeta, limitClause } = require('../utils/pagination');
const { bool } = require('../utils/format');

function toNotification(row) {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    refType: row.ref_type,
    refId: row.ref_id,
    isRead: bool(row.is_read),
    createdAt: row.created_at,
  };
}

/** GET /notifications — terbaru di atas, beserta jumlah belum dibaca untuk badge lonceng (REQ-NTF-02) */
async function list(req, res) {
  const page = parsePage(req.query);
  const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM notifications WHERE user_id = ?', [req.user.id]);
  const [[{ unread }]] = await pool.execute('SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = 0', [
    req.user.id,
  ]);
  const [rows] = await pool.execute(
    `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC${limitClause(page)}`,
    [req.user.id]
  );
  return ok(res, { items: rows.map(toNotification), unreadCount: Number(unread) }, 'Berhasil', 200, pageMeta(page, total));
}

/** PATCH /notifications/{id}/read (REQ-NTF-03) */
async function markRead(req, res) {
  const [result] = await pool.execute('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [
    Number(req.params.id),
    req.user.id,
  ]);
  if (result.affectedRows === 0) throw new AppError(404, 'Notifikasi tidak ditemukan.');
  return ok(res, null, 'Notifikasi ditandai dibaca.');
}

/** PATCH /notifications/read-all (REQ-NTF-03) */
async function markAllRead(req, res) {
  await pool.execute('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', [req.user.id]);
  return ok(res, null, 'Semua notifikasi ditandai dibaca.');
}

module.exports = { list, markRead, markAllRead };
