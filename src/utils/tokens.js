const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

/**
 * Access token (REQ-AUTH-05): JWT berumur pendek berisi id dan role pengguna.
 */
function signAccessToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role, type: 'access' }, env.jwt.accessSecret, {
    expiresIn: env.jwt.accessExpiresIn,
  });
}

function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.jwt.accessSecret);
  if (payload.type !== 'access') throw new Error('Jenis token salah');
  return payload;
}

/**
 * Refresh token (REQ-AUTH-05): JWT dengan secret terpisah dan id unik (jti).
 * Yang disimpan di database hanya hash SHA-256 dari token ini.
 */
function signRefreshToken(user) {
  const jti = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + env.jwt.refreshDays * 24 * 60 * 60 * 1000);
  const token = jwt.sign({ sub: String(user.id), type: 'refresh', jti }, env.jwt.refreshSecret, {
    expiresIn: `${env.jwt.refreshDays}d`,
  });
  return { token, jti, expiresAt, hash: sha256(token) };
}

function verifyRefreshToken(token) {
  const payload = jwt.verify(token, env.jwt.refreshSecret);
  if (payload.type !== 'refresh') throw new Error('Jenis token salah');
  return payload;
}

/** Durasi access token dalam detik, untuk informasi klien. */
function accessTokenSeconds() {
  const decoded = jwt.decode(signAccessToken({ id: 0, role: 'member' }));
  return decoded.exp - decoded.iat;
}

module.exports = { sha256, signAccessToken, verifyAccessToken, signRefreshToken, verifyRefreshToken, accessTokenSeconds };
