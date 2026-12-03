const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const env = require('../config/env');
const AppError = require('../utils/AppError');

const ALLOWED_MIME = { 'image/jpeg': '.jpg', 'image/png': '.png' };
const MAX_FILE_SIZE = 2 * 1024 * 1024; // REQ-PRD-02, REQ-TRX-06: maksimal 2 MB

/**
 * Membuat middleware unggah gambar ke uploads/<folder>/ dengan nama file acak (NFR-SEC-08).
 * Hanya JPG/PNG yang diterima; file lain ditolak dengan 400.
 */
function imageUpload(folder) {
  const dir = path.join(env.uploadDir, folder);
  fs.mkdirSync(dir, { recursive: true });

  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, dir),
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}${ALLOWED_MIME[file.mimetype]}`),
  });

  return multer({
    storage,
    limits: { fileSize: MAX_FILE_SIZE, files: 5 },
    fileFilter: (req, file, cb) => {
      if (ALLOWED_MIME[file.mimetype]) return cb(null, true);
      return cb(new AppError(400, 'File harus berupa gambar JPG atau PNG.'));
    },
  });
}

/** Path publik yang disimpan di database, misalnya /uploads/products/abc.jpg */
function publicPath(folder, file) {
  return `/uploads/${folder}/${file.filename}`;
}

/** Menghapus file unggahan dari disk (dipanggil saat foto dihapus atau request gagal). */
function removeUpload(publicUrl) {
  if (!publicUrl || !publicUrl.startsWith('/uploads/')) return;
  const relative = publicUrl.replace(/^\/uploads\//, '');
  const full = path.join(env.uploadDir, relative);
  if (!full.startsWith(env.uploadDir)) return;
  fs.promises.unlink(full).catch(() => {});
}

/** Menghapus file yang baru diunggah bila validasi gagal setelah multer menyimpan file. */
function discardRequestFiles(req) {
  const files = [];
  if (req.file) files.push(req.file);
  if (Array.isArray(req.files)) files.push(...req.files);
  files.forEach((f) => fs.promises.unlink(f.path).catch(() => {}));
}

module.exports = { imageUpload, publicPath, removeUpload, discardRequestFiles };
