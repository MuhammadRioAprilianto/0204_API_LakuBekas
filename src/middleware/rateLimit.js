const rateLimit = require('express-rate-limit');
const env = require('../config/env');

/**
 * NFR-SEC-06: maksimal 5 percobaan login GAGAL per 15 menit untuk kombinasi IP + email.
 * Login yang berhasil tidak dihitung (skipSuccessfulRequests).
 */
const loginLimiter = rateLimit({
  windowMs: env.login.windowMinutes * 60 * 1000,
  limit: env.login.maxAttempts,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}|${String(req.body && req.body.email ? req.body.email : '').toLowerCase()}`,
  handler: (req, res) =>
    res.status(429).json({
      success: false,
      message: `Terlalu banyak percobaan login. Coba lagi dalam ${env.login.windowMinutes} menit.`,
    }),
});

module.exports = { loginLimiter };
