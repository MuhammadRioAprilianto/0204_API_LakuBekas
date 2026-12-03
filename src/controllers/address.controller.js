const pool = require('../config/db');
const { withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateAddress, hasErrors, str, toBool } = require('../utils/validators');
const { likePattern } = require('../utils/pagination');
const mappers = require('../utils/mappers');

/** Mengambil alamat milik pengguna; 404 bila tidak ada atau milik orang lain (REQ-ROLE-05). */
async function findOwned(db, id, userId) {
  const [rows] = await db.execute('SELECT * FROM addresses WHERE id = ? AND user_id = ? LIMIT 1', [id, userId]);
  if (!rows[0]) throw new AppError(404, 'Alamat tidak ditemukan.');
  return rows[0];
}

function fields(body) {
  return {
    label: str(body.label),
    recipientName: str(body.recipientName),
    phone: str(body.phone),
    provinceId: str(body.provinceId),
    provinceName: str(body.provinceName),
    cityId: str(body.cityId),
    cityName: str(body.cityName),
    detail: str(body.detail),
    isMeetingPoint: toBool(body.isMeetingPoint) ? 1 : 0,
    isDefault: toBool(body.isDefault) ? 1 : 0,
  };
}

/** GET /addresses?q= (REQ-PRF-04, REQ-PRF-07): alamat utama di urutan teratas */
async function list(req, res) {
  const params = [req.user.id];
  let where = 'user_id = ?';
  if (str(req.query.q)) {
    where += ' AND (label LIKE ? OR city_name LIKE ? OR detail LIKE ?)';
    const like = likePattern(req.query.q);
    params.push(like, like, like);
  }
  const [rows] = await pool.execute(
    `SELECT * FROM addresses WHERE ${where} ORDER BY is_default DESC, updated_at DESC`,
    params
  );
  return ok(res, rows.map(mappers.address));
}

/** GET /addresses/{id} */
async function detail(req, res) {
  const row = await findOwned(pool, Number(req.params.id), req.user.id);
  return ok(res, mappers.address(row));
}

/** POST /addresses (REQ-PRF-03). Alamat pertama otomatis menjadi alamat utama. */
async function create(req, res) {
  const errors = validateAddress(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data alamat tidak valid.', errors);
  const f = fields(req.body);

  const id = await withTransaction(async (conn) => {
    const [[{ total }]] = await conn.execute('SELECT COUNT(*) AS total FROM addresses WHERE user_id = ?', [req.user.id]);
    const makeDefault = f.isDefault || Number(total) === 0 ? 1 : 0;
    if (makeDefault) await conn.execute('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
    const [result] = await conn.execute(
      `INSERT INTO addresses (user_id, label, recipient_name, phone, province_id, province_name, city_id, city_name,
         detail, is_meeting_point, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [req.user.id, f.label, f.recipientName, f.phone, f.provinceId, f.provinceName, f.cityId, f.cityName, f.detail,
        f.isMeetingPoint, makeDefault]
    );
    return result.insertId;
  });
  const row = await findOwned(pool, id, req.user.id);
  return created(res, mappers.address(row), 'Alamat berhasil ditambahkan.');
}

/** PUT /addresses/{id} (REQ-PRF-05): menjadikan utama membatalkan status utama alamat lain */
async function update(req, res) {
  const id = Number(req.params.id);
  const errors = validateAddress(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data alamat tidak valid.', errors);
  const f = fields(req.body);

  await withTransaction(async (conn) => {
    const current = await findOwned(conn, id, req.user.id);
    // Alamat utama tidak bisa "dilepas" tanpa memilih alamat utama lain
    const makeDefault = f.isDefault || current.is_default ? 1 : 0;
    if (makeDefault) await conn.execute('UPDATE addresses SET is_default = 0 WHERE user_id = ?', [req.user.id]);
    await conn.execute(
      `UPDATE addresses SET label = ?, recipient_name = ?, phone = ?, province_id = ?, province_name = ?, city_id = ?,
         city_name = ?, detail = ?, is_meeting_point = ?, is_default = ? WHERE id = ?`,
      [f.label, f.recipientName, f.phone, f.provinceId, f.provinceName, f.cityId, f.cityName, f.detail,
        f.isMeetingPoint, makeDefault, id]
    );
  });
  const row = await findOwned(pool, id, req.user.id);
  return ok(res, mappers.address(row), 'Alamat berhasil diperbarui.');
}

/** DELETE /addresses/{id} (REQ-PRF-06): ditolak bila dipakai transaksi aktif */
async function remove(req, res) {
  const id = Number(req.params.id);
  const current = await findOwned(pool, id, req.user.id);
  const [[{ used }]] = await pool.execute(
    "SELECT COUNT(*) AS used FROM transactions WHERE address_id = ? AND status IN ('waiting','confirmed','handover')",
    [id]
  );
  if (Number(used) > 0) {
    throw new AppError(409, 'Alamat sedang dipakai transaksi aktif dan tidak dapat dihapus.');
  }
  await withTransaction(async (conn) => {
    await conn.execute('DELETE FROM addresses WHERE id = ?', [id]);
    if (current.is_default) {
      // Alamat terbaru otomatis menjadi alamat utama
      const [rest] = await conn.execute('SELECT id FROM addresses WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1', [
        req.user.id,
      ]);
      if (rest[0]) await conn.execute('UPDATE addresses SET is_default = 1 WHERE id = ?', [rest[0].id]);
    }
  });
  return ok(res, null, 'Alamat berhasil dihapus.');
}

module.exports = { list, detail, create, update, remove };
