const env = require('./config/env');
const app = require('./app');
const offerModel = require('./models/offer.model');

// 0.0.0.0 agar bisa diakses dari HP/emulator di jaringan yang sama
app.listen(env.port, '0.0.0.0', () => {
  console.log(`Laku Bekas API berjalan di http://localhost:${env.port}/api/v1`);
  console.log(`Emulator Android: http://10.0.2.2:${env.port}/api/v1`);
});

// REQ-OFR-09: periksa penawaran kedaluwarsa setiap menit
const EXPIRE_INTERVAL_MS = 60 * 1000;
setInterval(() => {
  offerModel
    .expireOverdue()
    .then((count) => {
      if (count > 0) console.log(`${count} penawaran ditandai kedaluwarsa.`);
    })
    .catch((err) => console.error('Gagal memeriksa penawaran kedaluwarsa:', err.message));
}, EXPIRE_INTERVAL_MS);
