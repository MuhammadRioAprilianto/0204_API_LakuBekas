const pool = require('../config/db');
const { withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateReport, hasErrors, str, int, REPORT_REASONS, REPORT_STATUSES } = require('../utils/validators');
const { parsePage, pageMeta, limitClause, likePattern } = require('../utils/pagination');
const { notify, notifyAdmins } = require('../utils/notify');
const productModel = require('../models/product.model');
const moderation = require('../services/moderation');

const REASON_LABELS = {
  fraud: 'Penipuan',
  prohibited: 'Barang Terlarang',
  mismatch: 'Informasi Tidak Sesuai',
  duplicate: 'Duplikat',
  other: 'Lainnya',
};
const STATUS_LABELS = { open: 'Terbuka', reviewed: 'Ditinjau', resolved: 'Selesai', rejected: 'Ditolak' };

const REPORT_SELECT = `SELECT r.*, p.title AS product_title, p.status AS product_status, p.block_reason AS product_block_reason,
    p.seller_id, s.name AS seller_name, s.status AS seller_status, u.name AS reporter_name,
    (SELECT pi.image_url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order ASC, pi.id ASC LIMIT 1)
      AS thumbnail_url
  FROM reports r
  JOIN products p ON p.id = r.product_id
  JOIN users s ON s.id = p.seller_id
  JOIN users u ON u.id = r.reporter_id`;

function toReport(row) {
  return {
    id: row.id,
    reason: row.reason,
    description: row.description,
    status: row.status,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    product: {
      id: row.product_id,
      title: row.product_title,
      status: row.product_status,
      blockReason: row.product_block_reason,
      thumbnailUrl: row.thumbnail_url,
      sellerId: row.seller_id,
      sellerName: row.seller_name,
      sellerStatus: row.seller_status,
    },
    reporter: { id: row.reporter_id, name: row.reporter_name },
  };
}

async function findById(id) {
  const [rows] = await pool.execute(`${REPORT_SELECT} WHERE r.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

const isAdmin = (req) => req.user.role === 'admin';

/**
 * GET /reports?status=&reason=&q= (REQ-RPT-02, REQ-RPT-05)
 * Admin: seluruh laporan, cari judul barang atau nama pelapor. Member: laporan miliknya sendiri.
 */
async function list(req, res) {
  const page = parsePage(req.query);
  const where = [];
  const params = [];
  if (!isAdmin(req)) {
    where.push('r.reporter_id = ?');
    params.push(req.user.id);
  }
  if (REPORT_STATUSES.includes(req.query.status)) {
    where.push('r.status = ?');
    params.push(req.query.status);
  }
  if (REPORT_REASONS.includes(req.query.reason)) {
    where.push('r.reason = ?');
    params.push(req.query.reason);
  }
  if (str(req.query.q)) {
    where.push(isAdmin(req) ? '(p.title LIKE ? OR u.name LIKE ?)' : 'p.title LIKE ?');
    params.push(likePattern(req.query.q));
    if (isAdmin(req)) params.push(likePattern(req.query.q));
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM reports r JOIN products p ON p.id = r.product_id JOIN users u ON u.id = r.reporter_id ${whereSql}`,
    params
  );
  const [rows] = await pool.execute(`${REPORT_SELECT} ${whereSql} ORDER BY r.created_at DESC${limitClause(page)}`, params);
  return ok(res, rows.map(toReport), 'Berhasil', 200, pageMeta(page, total));
}

/** GET /reports/{id} — Admin atau pelapor */
async function detail(req, res) {
  const row = await findById(Number(req.params.id));
  if (!row || (!isAdmin(req) && row.reporter_id !== req.user.id)) throw new AppError(404, 'Laporan tidak ditemukan.');
  return ok(res, toReport(row));
}

/** POST /reports {productId, reason, description} (REQ-RPT-01) */
async function create(req, res) {
  if (isAdmin(req)) throw new AppError(403, 'Admin tidak dapat membuat laporan.');
  const productId = int(req.body.productId);
  const product = Number.isInteger(productId) ? await productModel.findRaw(null, productId) : null;
  if (!product) throw new AppError(404, 'Barang tidak ditemukan.');
  if (product.seller_id === req.user.id) throw new AppError(409, 'Tidak dapat melaporkan iklan milik sendiri.');
  const errors = validateReport(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data laporan tidak valid.', errors);
  const [open] = await pool.execute(
    "SELECT id FROM reports WHERE reporter_id = ? AND product_id = ? AND status = 'open' LIMIT 1",
    [req.user.id, productId]
  );
  if (open[0]) throw new AppError(409, 'Kamu sudah memiliki laporan terbuka untuk iklan ini.');

  const reason = str(req.body.reason);
  const id = await withTransaction(async (conn) => {
    const [result] = await conn.execute('INSERT INTO reports (reporter_id, product_id, reason, description) VALUES (?, ?, ?, ?)', [
      req.user.id,
      productId,
      reason,
      str(req.body.description),
    ]);
    await notifyAdmins(conn, {
      type: 'report_new',
      title: 'Laporan iklan baru',
      body: `${product.title} dilaporkan: ${REASON_LABELS[reason]}.`,
      refType: 'report',
      refId: result.insertId,
    });
    return result.insertId;
  });
  return created(res, toReport(await findById(id)), 'Laporan terkirim. Admin akan meninjaunya.');
}

/**
 * PUT /reports/{id} (REQ-RPT-03, REQ-RPT-06)
 * Member (pelapor): {description} selama status Terbuka.
 * Admin: {status, adminNote, action?} dengan action "block_product" atau "suspend_seller".
 */
async function update(req, res) {
  const id = Number(req.params.id);
  const row = await findById(id);
  if (!row || (!isAdmin(req) && row.reporter_id !== req.user.id)) throw new AppError(404, 'Laporan tidak ditemukan.');

  if (!isAdmin(req)) {
    if (row.status !== 'open') throw new AppError(409, 'Laporan yang sudah diproses tidak dapat diubah.');
    const errors = validateReport(req.body, { partial: true });
    if (hasErrors(errors)) throw new AppError(422, 'Data laporan tidak valid.', errors);
    await pool.execute('UPDATE reports SET description = ? WHERE id = ?', [str(req.body.description), id]);
    return ok(res, toReport(await findById(id)), 'Laporan diperbarui.');
  }

  const action = str(req.body.action);
  let status = str(req.body.status);
  const adminNote = str(req.body.adminNote);
  if (action === 'block_product' || action === 'suspend_seller') status = 'resolved';
  if (!REPORT_STATUSES.includes(status)) throw new AppError(422, 'Status laporan tidak valid.', { status: 'Pilih status laporan.' });
  if (adminNote.length > 255) throw new AppError(422, 'Catatan admin maksimal 255 karakter.', { adminNote: 'Maksimal 255 karakter.' });
  if ((action || status === 'rejected') && adminNote.length < 5) {
    throw new AppError(422, 'Catatan admin wajib diisi (minimal 5 karakter).', { adminNote: 'Tulis alasan tindakan (minimal 5 karakter).' });
  }

  await withTransaction(async (conn) => {
    await conn.execute('UPDATE reports SET status = ?, admin_note = ?, handled_by = ? WHERE id = ?', [
      status,
      adminNote || null,
      req.user.id,
      id,
    ]);
    if (action === 'block_product' && row.product_status !== 'blocked') {
      const product = await productModel.findRaw(conn, row.product_id);
      if (product) await moderation.blockProduct(conn, product, adminNote);
    }
    if (action === 'suspend_seller' && row.seller_status !== 'suspended') {
      await moderation.suspendUser(conn, row.seller_id, adminNote);
    }
    if (status !== row.status) {
      await notify(conn, row.reporter_id, {
        type: 'report_updated',
        title: `Laporan ${STATUS_LABELS[status].toLowerCase()}`,
        body: `Laporanmu untuk ${row.product_title} berstatus ${STATUS_LABELS[status]}.${adminNote ? ` Catatan: ${adminNote}` : ''}`,
        refType: 'report',
        refId: id,
      });
    }
  });
  return ok(res, toReport(await findById(id)), 'Laporan diperbarui.');
}

/** DELETE /reports/{id} (REQ-RPT-04): pelapor menarik laporan Terbuka; Admin menghapus laporan spam */
async function remove(req, res) {
  const id = Number(req.params.id);
  const row = await findById(id);
  if (!row || (!isAdmin(req) && row.reporter_id !== req.user.id)) throw new AppError(404, 'Laporan tidak ditemukan.');
  if (!isAdmin(req) && row.status !== 'open') throw new AppError(409, 'Hanya laporan Terbuka yang dapat ditarik.');
  await pool.execute('DELETE FROM reports WHERE id = ?', [id]);
  return ok(res, null, isAdmin(req) ? 'Laporan dihapus.' : 'Laporan ditarik.');
}

module.exports = { list, detail, create, update, remove, toReport, REPORT_SELECT };
