/**
 * Membaca parameter pagination ?page (mulai 1) dan ?limit (default 20, maksimal 50) — SRS 4.4.
 * Nilai sudah dipastikan bilangan bulat, sehingga aman disisipkan langsung ke klausa LIMIT/OFFSET
 * (mysql2 tidak menerima placeholder ? untuk LIMIT pada sebagian versi MySQL 8).
 */
function parsePage(query, defaultLimit = 20) {
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, offset: (page - 1) * limit };
}

/** Objek meta untuk respons daftar: { page, limit, total }. */
function pageMeta({ page, limit }, total) {
  return { page, limit, total: Number(total) || 0 };
}

/** Klausa LIMIT/OFFSET dari hasil parsePage. */
function limitClause({ limit, offset }) {
  return ` LIMIT ${Number(limit)} OFFSET ${Number(offset)}`;
}

/** Mengubah kata kunci pencarian menjadi pola LIKE yang aman (karakter % dan _ di-escape). */
function likePattern(keyword) {
  const clean = String(keyword || '').trim().replace(/[\\%_]/g, (c) => `\\${c}`);
  return `%${clean}%`;
}

module.exports = { parsePage, pageMeta, limitClause, likePattern };
