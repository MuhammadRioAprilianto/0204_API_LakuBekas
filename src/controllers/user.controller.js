const AppError = require('../utils/AppError');
const { ok } = require('../utils/response');
const { validateProfile, hasErrors, str } = require('../utils/validators');
const { publicPath, removeUpload } = require('../middleware/upload');
const userModel = require('../models/user.model');

/** PUT /users/me (REQ-PRF-01) */
async function updateMe(req, res) {
  const errors = validateProfile(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data profil tidak valid.', errors);
  const user = await userModel.updateProfile(req.user.id, {
    name: str(req.body.name),
    phone: str(req.body.phone),
    city: str(req.body.city),
    bio: str(req.body.bio),
  });
  return ok(res, { user: userModel.toPublicUser(user) }, 'Profil berhasil diperbarui.');
}

/** POST /users/me/avatar, field multipart "avatar" (REQ-PRF-02) */
async function uploadAvatar(req, res) {
  if (!req.file) throw new AppError(422, 'Pilih foto avatar terlebih dahulu.', { avatar: 'Foto wajib dipilih.' });
  const before = await userModel.findById(req.user.id);
  const user = await userModel.updateAvatar(req.user.id, publicPath('avatars', req.file));
  if (before && before.avatar_url) removeUpload(before.avatar_url);
  return ok(res, { user: userModel.toPublicUser(user) }, 'Foto profil diperbarui.');
}

/**
 * GET /users/{id} — profil publik penjual (REQ-PRF-08).
 * Admin juga melihat email, nomor HP, dan status akun untuk keperluan moderasi.
 */
async function publicProfile(req, res) {
  const row = await userModel.findPublicProfile(Number(req.params.id));
  if (!row || row.role === 'admin') throw new AppError(404, 'Pengguna tidak ditemukan.');
  const data = {
    id: row.id,
    name: row.name,
    avatarUrl: row.avatar_url,
    city: row.city,
    bio: row.bio,
    createdAt: row.created_at,
    ratingAvg: row.rating_avg === null ? 0 : Number(row.rating_avg),
    ratingCount: Number(row.rating_count),
    soldCount: Number(row.sold_count),
    activeProductCount: Number(row.active_count),
    status: row.status,
  };
  if (req.user && req.user.role === 'admin') {
    data.email = row.email;
    data.phone = row.phone;
    data.suspendReason = row.suspend_reason;
  }
  return ok(res, data);
}

module.exports = { updateMe, uploadAvatar, publicProfile };
