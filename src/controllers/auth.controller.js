const bcrypt = require('bcryptjs');
const AppError = require('../utils/AppError');
const { ok, created } = require('../utils/response');
const { validateRegister, validateLogin, hasErrors } = require('../utils/validators');
const tokens = require('../utils/tokens');
const userModel = require('../models/user.model');
const refreshTokenModel = require('../models/refreshToken.model');

const BCRYPT_COST = 10; // NFR-SEC-01

/** Membuat pasangan access + refresh token dan menyimpan hash refresh token. */
async function issueTokens(user) {
  const accessToken = tokens.signAccessToken(user);
  const refresh = tokens.signRefreshToken(user);
  await refreshTokenModel.insert({
    userId: user.id,
    jti: refresh.jti,
    tokenHash: refresh.hash,
    expiresAt: refresh.expiresAt,
  });
  return {
    accessToken,
    refreshToken: refresh.token,
    tokenType: 'Bearer',
    accessTokenExpiresIn: tokens.accessTokenSeconds(),
  };
}

/** POST /auth/register (REQ-AUTH-01..04) */
async function register(req, res) {
  const errors = validateRegister(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data registrasi tidak valid.', errors);

  const email = req.body.email.trim().toLowerCase();
  if (await userModel.findByEmail(email)) {
    throw new AppError(409, 'Email sudah terdaftar.', { email: 'Email sudah terdaftar.' });
  }

  const passwordHash = await bcrypt.hash(req.body.password, BCRYPT_COST);
  const user = await userModel.create({
    name: req.body.name.trim(),
    email,
    phone: req.body.phone.trim(),
    passwordHash,
    role: 'member', // REQ-ROLE-06: admin tidak bisa dibuat lewat registrasi
  });
  return created(res, { user: userModel.toPublicUser(user) }, 'Akun berhasil dibuat. Silakan masuk.');
}

/** POST /auth/login (REQ-AUTH-05, 06, 11) */
async function login(req, res) {
  const errors = validateLogin(req.body);
  if (hasErrors(errors)) throw new AppError(422, 'Data login tidak valid.', errors);

  const user = await userModel.findByEmail(req.body.email.trim());
  const passwordOk = user ? await bcrypt.compare(req.body.password, user.password_hash) : false;
  // Pesan sengaja umum agar tidak membocorkan field mana yang salah (REQ-AUTH-06)
  if (!user || !passwordOk) throw new AppError(401, 'Email atau kata sandi salah.');
  if (user.status === 'suspended') throw new AppError(403, 'Akun Anda ditangguhkan, hubungi admin.');

  const pair = await issueTokens(user);
  return ok(res, { user: userModel.toPublicUser(user), ...pair }, 'Berhasil masuk.');
}

/** POST /auth/refresh (REQ-AUTH-08, 09) - rotasi refresh token */
async function refresh(req, res) {
  const refreshToken = req.body && req.body.refreshToken;
  if (!refreshToken) throw new AppError(400, 'Refresh token wajib dikirim.');

  let payload;
  try {
    payload = tokens.verifyRefreshToken(refreshToken);
  } catch (e) {
    throw new AppError(401, 'Sesi berakhir, silakan masuk kembali.');
  }

  const stored = await refreshTokenModel.findByHash(tokens.sha256(refreshToken));
  if (!stored || stored.user_id !== Number(payload.sub)) {
    throw new AppError(401, 'Sesi berakhir, silakan masuk kembali.');
  }
  if (stored.revoked_at) {
    // Token lama dipakai ulang: kemungkinan dicuri. Cabut semua sesi pengguna ini.
    await refreshTokenModel.revokeAllForUser(stored.user_id);
    throw new AppError(401, 'Sesi berakhir, silakan masuk kembali.');
  }
  if (new Date(stored.expires_at).getTime() < Date.now()) {
    throw new AppError(401, 'Sesi berakhir, silakan masuk kembali.');
  }

  const user = await userModel.findById(stored.user_id);
  if (!user) throw new AppError(401, 'Akun tidak ditemukan.');
  if (user.status === 'suspended') {
    await refreshTokenModel.revokeAllForUser(user.id);
    throw new AppError(403, 'Akun Anda ditangguhkan, hubungi admin.');
  }

  await refreshTokenModel.revoke(stored.id);
  const pair = await issueTokens(user);
  return ok(res, { user: userModel.toPublicUser(user), ...pair }, 'Token diperbarui.');
}

/** POST /auth/logout (REQ-AUTH-10) */
async function logout(req, res) {
  const refreshToken = req.body && req.body.refreshToken;
  if (refreshToken) {
    const stored = await refreshTokenModel.findByHash(tokens.sha256(refreshToken));
    if (stored && stored.user_id === req.user.id) await refreshTokenModel.revoke(stored.id);
  }
  return ok(res, null, 'Berhasil keluar.');
}

/** GET /auth/me */
async function me(req, res) {
  const user = await userModel.findById(req.user.id);
  return ok(res, { user: userModel.toPublicUser(user) });
}

module.exports = { register, login, refresh, logout, me };
