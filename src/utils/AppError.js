/**
 * Error yang sengaja dilempar oleh aplikasi dan diterjemahkan menjadi respons JSON
 * oleh middleware errorHandler.
 *
 * @example throw new AppError(404, 'Barang tidak ditemukan');
 * @example throw new AppError(422, 'Data tidak valid', { email: 'Format email tidak valid.' });
 */
class AppError extends Error {
  constructor(status, message, errors = undefined) {
    super(message);
    this.status = status;
    this.errors = errors;
  }
}

module.exports = AppError;
