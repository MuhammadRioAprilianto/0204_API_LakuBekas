const AppError = require('../utils/AppError');
const { verifyAccessToken } = require('../utils/tokens');
const userModel = require('../models/user.model');

function readBearer(req) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  return scheme === 'Bearer' && token ? token : null;
}

/**
 * Wajib login. Menaruh data pengguna di req.user = { id, role, name }.
 * 401 bila token tidak ada / tidak valid / kedaluwarsa (memicu refresh di aplikasi, REQ-AUTH-08).
 */
async function authenticate(req, res, next) {
  try {
    const token = readBearer(req);
    if (!token) throw new AppError(401, 'Silakan masuk terlebih dahulu.');
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch (e) {
      throw new AppError(401, 'Token tidak valid atau sudah kedaluwarsa.');
    }
    const user = await userModel.findById(Number(payload.sub));
    if (!user) throw new AppError(401, 'Akun tidak ditemukan.');
    if (user.status === 'suspended') throw new AppError(403, 'Akun Anda ditangguhkan, hubungi admin.');
    req.user = { id: user.id, role: user.role, name: user.name };
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Login opsional: dipakai endpoint publik yang tampil berbeda bila pengguna login
 * (misalnya Beranda menyembunyikan barang milik sendiri dan menandai favorit).
 * Tanpa token = Guest. Token yang dikirim tetapi kedaluwarsa dibalas 401 agar aplikasi
 * memperbarui token (REQ-AUTH-08) dan tidak diam-diam diperlakukan sebagai Guest.
 */
function optionalAuth(req, res, next) {
  const token = readBearer(req);
  if (!token) return next();
  try {
    const payload = verifyAccessToken(token);
    req.user = { id: Number(payload.sub), role: payload.role };
    return next();
  } catch (e) {
    return next(new AppError(401, 'Token tidak valid atau sudah kedaluwarsa.'));
  }
}

/** Otorisasi berbasis peran (REQ-ROLE-04). Contoh: requireRole('admin') */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(new AppError(403, 'Anda tidak memiliki akses ke fitur ini.'));
    }
    next();
  };
}

module.exports = { authenticate, optionalAuth, requireRole };
