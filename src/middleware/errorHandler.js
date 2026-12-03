const AppError = require('../utils/AppError');
const { discardRequestFiles } = require('./upload');

function notFound(req, res, next) {
  next(new AppError(404, `Endpoint ${req.method} ${req.originalUrl} tidak ditemukan.`));
}

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: 'Ukuran file maksimal 2 MB.',
  LIMIT_FILE_COUNT: 'Maksimal 5 foto.',
  LIMIT_UNEXPECTED_FILE: 'Nama field file tidak sesuai.',
};

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  // File yang sudah tersimpan oleh multer dihapus bila request akhirnya gagal
  discardRequestFiles(req);

  // JSON body rusak
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Format JSON tidak valid.' });
  }
  // Error dari multer (unggah file)
  if (err.name === 'MulterError') {
    return res.status(400).json({ success: false, message: MULTER_MESSAGES[err.code] || 'Gagal mengunggah file.' });
  }
  if (err instanceof AppError) {
    const body = { success: false, message: err.message };
    if (err.errors) body.errors = err.errors;
    return res.status(err.status).json(body);
  }
  // Pelanggaran unique key yang lolos dari pengecekan aplikasi (misalnya request ganda bersamaan)
  if (err.code === 'ER_DUP_ENTRY') {
    return res.status(409).json({ success: false, message: 'Data yang sama sudah ada.' });
  }
  console.error(err);
  return res.status(500).json({ success: false, message: 'Terjadi kesalahan pada server.' });
}

module.exports = { notFound, errorHandler };
