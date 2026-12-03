const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variabel lingkungan ${name} belum diisi. Salin .env.example menjadi .env lalu lengkapi.`);
  }
  return value;
}

const env = {
  port: Number(process.env.PORT || 3000),
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'lakubekas',
  },
  jwt: {
    accessSecret: required('JWT_ACCESS_SECRET'),
    refreshSecret: required('JWT_REFRESH_SECRET'),
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshDays: Number(process.env.REFRESH_TOKEN_DAYS || 7),
  },
  login: {
    maxAttempts: Number(process.env.LOGIN_MAX_ATTEMPTS || 5),
    windowMinutes: Number(process.env.LOGIN_WINDOW_MINUTES || 15),
  },
  uploadDir: path.resolve(__dirname, '../../uploads'),
};

// NFR-SEC-02: dua secret berbeda, masing-masing minimal 32 karakter
if (env.jwt.accessSecret.length < 32 || env.jwt.refreshSecret.length < 32) {
  throw new Error('JWT_ACCESS_SECRET dan JWT_REFRESH_SECRET minimal 32 karakter.');
}
if (env.jwt.accessSecret === env.jwt.refreshSecret) {
  throw new Error('JWT_ACCESS_SECRET dan JWT_REFRESH_SECRET harus berbeda.');
}

module.exports = env;
