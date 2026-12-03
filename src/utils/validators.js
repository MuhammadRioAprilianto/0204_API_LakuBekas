/**
 * Validator input sederhana tanpa pustaka tambahan.
 * Setiap fungsi validasi mengembalikan objek { field: 'pesan error' }.
 * Objek kosong berarti data valid. Aturan yang sama dipakai di aplikasi Android (Validators.kt).
 */

const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_REGEX = /^(08|\+62)[0-9]{8,12}$/;

const CONDITIONS = ['like_new', 'good', 'fair'];
const HANDOVER_METHODS = ['cod', 'shipping'];
const PAYMENT_METHODS = ['cash', 'transfer'];
const REPORT_REASONS = ['fraud', 'prohibited', 'mismatch', 'duplicate', 'other'];
const REPORT_STATUSES = ['open', 'reviewed', 'resolved', 'rejected'];

const MIN_PRICE = 1000;
const MAX_PRICE = 100000000;

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const int = (v) => (v === undefined || v === null || v === '' ? NaN : Number(v));
const isInt = (v) => Number.isInteger(int(v));

/** Menerima true/false, 1/0, "true"/"false", "1"/"0" (multipart mengirim string). */
function toBool(v) {
  return v === true || v === 1 || v === '1' || v === 'true';
}

function validateRegister(body) {
  const errors = {};
  const name = str(body.name);
  const email = str(body.email);
  const phone = str(body.phone);
  const password = typeof body.password === 'string' ? body.password : '';

  // REQ-AUTH-01
  if (name.length < 3 || name.length > 50) errors.name = 'Nama harus 3–50 karakter.';
  if (!EMAIL_REGEX.test(email)) errors.email = 'Format email tidak valid.';
  if (!PHONE_REGEX.test(phone)) errors.phone = 'Nomor HP diawali 08 atau +62, 10–14 digit.';
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    errors.password = 'Kata sandi minimal 8 karakter dan berisi huruf serta angka.';
  }
  return errors;
}

function validateLogin(body) {
  const errors = {};
  if (!EMAIL_REGEX.test(str(body.email))) errors.email = 'Format email tidak valid.';
  if (typeof body.password !== 'string' || body.password.length === 0) errors.password = 'Kata sandi wajib diisi.';
  return errors;
}

/** REQ-PRF-01 */
function validateProfile(body) {
  const errors = {};
  const name = str(body.name);
  if (name.length < 3 || name.length > 50) errors.name = 'Nama harus 3–50 karakter.';
  if (!PHONE_REGEX.test(str(body.phone))) errors.phone = 'Nomor HP diawali 08 atau +62, 10–14 digit.';
  if (str(body.city).length > 80) errors.city = 'Kota maksimal 80 karakter.';
  if (str(body.bio).length > 160) errors.bio = 'Bio maksimal 160 karakter.';
  return errors;
}

/** REQ-PRF-03 */
function validateAddress(body) {
  const errors = {};
  const label = str(body.label);
  if (label.length < 2 || label.length > 30) errors.label = 'Label harus 2–30 karakter.';
  const recipient = str(body.recipientName);
  if (recipient.length < 3 || recipient.length > 50) errors.recipientName = 'Nama penerima harus 3–50 karakter.';
  if (!PHONE_REGEX.test(str(body.phone))) errors.phone = 'Nomor HP diawali 08 atau +62, 10–14 digit.';
  if (!str(body.provinceId) || !str(body.provinceName)) errors.province = 'Provinsi wajib dipilih.';
  if (!str(body.cityId) || !str(body.cityName)) errors.city = 'Kabupaten/kota wajib dipilih.';
  const detail = str(body.detail);
  if (detail.length < 10 || detail.length > 255) errors.detail = 'Detail alamat harus 10–255 karakter.';
  return errors;
}

/** REQ-CAT-01 */
function validateCategory(body) {
  const errors = {};
  const name = str(body.name);
  if (name.length < 3 || name.length > 30) errors.name = 'Nama kategori harus 3–30 karakter.';
  const icon = str(body.icon);
  if (!/^[a-z0-9_]{2,40}$/.test(icon)) errors.icon = 'Ikon wajib dipilih.';
  if (str(body.description).length > 160) errors.description = 'Deskripsi maksimal 160 karakter.';
  return errors;
}

/** REQ-PRD-01 (jumlah foto divalidasi terpisah di controller) */
function validateProduct(body) {
  const errors = {};
  const title = str(body.title);
  if (title.length < 5 || title.length > 80) errors.title = 'Judul harus 5–80 karakter.';
  if (!isInt(body.categoryId) || int(body.categoryId) <= 0) errors.categoryId = 'Kategori wajib dipilih.';
  if (!CONDITIONS.includes(str(body.condition))) errors.condition = 'Kondisi wajib dipilih.';
  const price = int(body.price);
  if (!Number.isInteger(price) || price < MIN_PRICE || price > MAX_PRICE) {
    errors.price = 'Harga harus Rp1.000 – Rp100.000.000.';
  }
  const description = str(body.description);
  if (description.length < 20 || description.length > 2000) errors.description = 'Deskripsi harus 20–2.000 karakter.';
  const city = str(body.cityName);
  if (city.length < 3 || city.length > 80) errors.cityName = 'Kota lokasi wajib diisi.';
  return errors;
}

/** REQ-OFR-01: harga > 0 dan < harga iklan, pesan maksimal 300 karakter */
function validateOffer(body, listedPrice) {
  const errors = {};
  const price = int(body.offeredPrice);
  if (!Number.isInteger(price) || price <= 0) errors.offeredPrice = 'Harga tawaran wajib diisi.';
  else if (price >= listedPrice) errors.offeredPrice = 'Harga tawaran harus lebih rendah dari harga iklan.';
  if (str(body.message).length > 300) errors.message = 'Pesan maksimal 300 karakter.';
  return errors;
}

/** REQ-TRX-02 */
function validateTransaction(body, { partial = false } = {}) {
  const errors = {};
  if (!partial) {
    if (!HANDOVER_METHODS.includes(str(body.handoverMethod))) errors.handoverMethod = 'Metode serah terima wajib dipilih.';
    if (!PAYMENT_METHODS.includes(str(body.paymentMethod))) errors.paymentMethod = 'Metode pembayaran wajib dipilih.';
  }
  if (!isInt(body.addressId) || int(body.addressId) <= 0) errors.addressId = 'Alamat atau titik temu wajib dipilih.';
  const time = new Date(body.meetingTime);
  if (!body.meetingTime || Number.isNaN(time.getTime())) errors.meetingTime = 'Jadwal wajib dipilih.';
  else if (time.getTime() < Date.now() - 60 * 1000) errors.meetingTime = 'Jadwal tidak boleh di masa lampau.';
  if (str(body.note).length > 255) errors.note = 'Catatan maksimal 255 karakter.';
  return errors;
}

/** REQ-REV-01 */
function validateReview(body) {
  const errors = {};
  const rating = int(body.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = 'Rating wajib 1–5 bintang.';
  if (str(body.comment).length > 500) errors.comment = 'Komentar maksimal 500 karakter.';
  return errors;
}

/** REQ-RPT-01 */
function validateReport(body, { partial = false } = {}) {
  const errors = {};
  if (!partial && !REPORT_REASONS.includes(str(body.reason))) errors.reason = 'Alasan laporan wajib dipilih.';
  const description = str(body.description);
  if (description.length < 10 || description.length > 500) errors.description = 'Keterangan harus 10–500 karakter.';
  return errors;
}

const hasErrors = (errors) => Object.keys(errors).length > 0;

module.exports = {
  validateRegister,
  validateLogin,
  validateProfile,
  validateAddress,
  validateCategory,
  validateProduct,
  validateOffer,
  validateTransaction,
  validateReview,
  validateReport,
  hasErrors,
  toBool,
  str,
  int,
  EMAIL_REGEX,
  PHONE_REGEX,
  CONDITIONS,
  REPORT_REASONS,
  REPORT_STATUSES,
};
