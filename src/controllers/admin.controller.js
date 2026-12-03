const pool = require('../config/db');
const { withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { ok } = require('../utils/response');
const { str, toBool } = require('../utils/validators');
const { parsePage, pageMeta } = require('../utils/pagination');
const userModel = require('../models/user.model');
const productModel = require('../models/product.model');
const moderation = require('../services/moderation');
const { toReport, REPORT_SELECT } = require('./report.controller');

/** 6 bulan terakhir dalam format YYYY-MM (WIB), dari yang terlama. */
function lastMonths(count) {
  const now = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const months = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

/** GET /admin/stats (REQ-ADM-01) */
async function stats(req, res) {
  const [[counts]] = await pool.execute(
    `SELECT
       (SELECT COUNT(*) FROM users WHERE role = 'member') AS total_users,
       (SELECT COUNT(*) FROM users WHERE role = 'member' AND status = 'suspended') AS suspended_users,
       (SELECT COUNT(*) FROM products WHERE status = 'active' AND deleted_at IS NULL) AS active_products,
       (SELECT COUNT(*) FROM products WHERE status = 'blocked' AND deleted_at IS NULL) AS blocked_products,
       (SELECT COUNT(*) FROM transactions WHERE status = 'completed'
          AND DATE_FORMAT(updated_at, '%Y-%m') = DATE_FORMAT(NOW(), '%Y-%m')) AS completed_this_month,
       (SELECT COUNT(*) FROM reports WHERE status = 'open') AS open_reports`
  );
  const [monthly] = await pool.execute(
    `SELECT DATE_FORMAT(updated_at, '%Y-%m') AS month, COUNT(*) AS total FROM transactions
     WHERE status = 'completed' AND updated_at >= DATE_SUB(DATE_FORMAT(NOW(), '%Y-%m-01'), INTERVAL 5 MONTH)
     GROUP BY month`
  );
  const byMonth = Object.fromEntries(monthly.map((m) => [m.month, Number(m.total)]));
  const [latest] = await pool.execute(`${REPORT_SELECT} ORDER BY r.created_at DESC LIMIT 5`);

  return ok(res, {
    totalUsers: Number(counts.total_users),
    suspendedUsers: Number(counts.suspended_users),
    activeProducts: Number(counts.active_products),
    blockedProducts: Number(counts.blocked_products),
    completedThisMonth: Number(counts.completed_this_month),
    openReports: Number(counts.open_reports),
    completedPerMonth: lastMonths(6).map((month) => ({ month, total: byMonth[month] || 0 })),
    latestReports: latest.map(toReport),
  });
}

/** GET /admin/users?q=&status= (REQ-ADM-02) */
async function users(req, res) {
  const page = parsePage(req.query);
  const { rows, total } = await userModel.listForAdmin({ q: str(req.query.q), status: req.query.status }, page);
  const data = rows.map((row) => ({
    ...userModel.toPublicUser(row),
    suspendReason: row.suspend_reason,
    productCount: Number(row.product_count),
  }));
  return ok(res, data, 'Berhasil', 200, pageMeta(page, total));
}

/** PATCH /admin/users/{id}/status {status: active|suspended, reason} (REQ-ADM-03, REQ-RPT-06) */
async function setUserStatus(req, res) {
  const id = Number(req.params.id);
  const user = await userModel.findById(id);
  if (!user || user.role !== 'member') throw new AppError(404, 'Pengguna tidak ditemukan.');
  const status = str(req.body.status);
  const reason = str(req.body.reason);
  if (!['active', 'suspended'].includes(status)) throw new AppError(422, 'Status tidak valid.', { status: 'Pilih status akun.' });
  if (status === 'suspended' && (reason.length < 5 || reason.length > 255)) {
    throw new AppError(422, 'Alasan penangguhan wajib diisi.', { reason: 'Alasan harus 5–255 karakter.' });
  }
  if (user.status === status) throw new AppError(409, status === 'suspended' ? 'Akun sudah ditangguhkan.' : 'Akun sudah aktif.');

  await withTransaction(async (conn) => {
    if (status === 'suspended') await moderation.suspendUser(conn, id, reason);
    else await moderation.activateUser(conn, id);
  });
  const updated = await userModel.findById(id);
  return ok(
    res,
    { ...userModel.toPublicUser(updated), suspendReason: updated.suspend_reason },
    status === 'suspended' ? 'Akun ditangguhkan.' : 'Akun diaktifkan kembali.'
  );
}

/** PATCH /admin/products/{id}/block {blocked: true|false, reason} (REQ-RPT-06) */
async function blockProduct(req, res) {
  const id = Number(req.params.id);
  const product = await productModel.findRaw(null, id);
  if (!product) throw new AppError(404, 'Barang tidak ditemukan.');
  const blocked = toBool(req.body.blocked);
  const reason = str(req.body.reason);

  if (blocked) {
    if (product.status === 'blocked') throw new AppError(409, 'Iklan sudah diblokir.');
    if (product.status === 'sold') throw new AppError(409, 'Iklan yang sudah terjual tidak dapat diblokir.');
    if (reason.length < 5 || reason.length > 255) {
      throw new AppError(422, 'Alasan pemblokiran wajib diisi.', { reason: 'Alasan harus 5–255 karakter.' });
    }
    await withTransaction((conn) => moderation.blockProduct(conn, product, reason));
  } else {
    if (product.status !== 'blocked') throw new AppError(409, 'Iklan tidak sedang diblokir.');
    await withTransaction((conn) => moderation.unblockProduct(conn, product));
  }
  const updated = await productModel.findRaw(null, id);
  return ok(
    res,
    { id: updated.id, status: updated.status, blockReason: updated.block_reason },
    blocked ? 'Iklan diblokir.' : 'Blokir iklan dibuka.'
  );
}

module.exports = { stats, users, setUserStatus, blockProduct };
