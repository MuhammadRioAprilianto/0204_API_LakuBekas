/** Format Rupiah tanpa desimal untuk teks notifikasi/pesan sistem: 150000 -> "Rp150.000" (NFR-QA-06). */
function rupiah(amount) {
  const value = Math.round(Number(amount) || 0);
  return `Rp${value.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

/** Mengubah TINYINT(1) MySQL menjadi boolean. */
const bool = (v) => v === 1 || v === true || v === '1';

module.exports = { rupiah, bool };
