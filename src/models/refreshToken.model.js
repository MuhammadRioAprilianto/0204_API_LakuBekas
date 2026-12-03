const pool = require('../config/db');

async function insert({ userId, jti, tokenHash, expiresAt }) {
  await pool.execute(
    'INSERT INTO refresh_tokens (user_id, jti, token_hash, expires_at) VALUES (?, ?, ?, ?)',
    [userId, jti, tokenHash, expiresAt]
  );
}

async function findByHash(tokenHash) {
  const [rows] = await pool.execute('SELECT * FROM refresh_tokens WHERE token_hash = ? LIMIT 1', [tokenHash]);
  return rows[0] || null;
}

async function revoke(id) {
  await pool.execute('UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL', [id]);
}

/** Dipakai saat logout dari semua perangkat, akun ditangguhkan, atau token lama dipakai ulang. */
async function revokeAllForUser(userId) {
  await pool.execute('UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL', [userId]);
}

module.exports = { insert, findByHash, revoke, revokeAllForUser };
