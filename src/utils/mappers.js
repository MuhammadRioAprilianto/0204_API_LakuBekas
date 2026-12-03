/**
 * Mengubah baris hasil query (snake_case) menjadi objek JSON camelCase yang dikirim ke aplikasi.
 * Data sensitif (password_hash, email, nomor HP) tidak pernah ikut kecuali disebut eksplisit (NFR-SEC-07).
 */
const { bool } = require('./format');

/** Ringkasan pengguna untuk ditampilkan ke pengguna lain. */
function userSummary(row, prefix = '') {
  const id = row[`${prefix}id`];
  if (id === null || id === undefined) return null;
  return {
    id,
    name: row[`${prefix}name`],
    avatarUrl: row[`${prefix}avatar_url`] || null,
    city: row[`${prefix}city`] || null,
  };
}

/** Kartu barang (Beranda, Cari, Barang Saya, Favorit). Query harus memilih alias di bawah. */
function productSummary(row) {
  return {
    id: row.id,
    title: row.title,
    price: Number(row.price),
    condition: row.condition,
    isNegotiable: bool(row.is_negotiable),
    cityName: row.city_name,
    status: row.status,
    blockReason: row.block_reason || null,
    viewCount: Number(row.view_count || 0),
    thumbnailUrl: row.thumbnail_url || null,
    categoryId: row.category_id,
    categoryName: row.category_name || null,
    sellerId: row.seller_id,
    sellerName: row.seller_name || null,
    favoriteId: row.favorite_id || null,
    offerCount: row.offer_count !== undefined ? Number(row.offer_count) : undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function category(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    icon: row.icon,
    description: row.description || null,
    isActive: bool(row.is_active),
    productCount: Number(row.product_count || 0),
  };
}

function address(row) {
  return {
    id: row.id,
    label: row.label,
    recipientName: row.recipient_name,
    phone: row.phone,
    provinceId: row.province_id,
    provinceName: row.province_name,
    cityId: row.city_id,
    cityName: row.city_name,
    detail: row.detail,
    isMeetingPoint: bool(row.is_meeting_point),
    isDefault: bool(row.is_default),
    createdAt: row.created_at,
  };
}

/** Teks alamat yang disalin ke transaksi (address_snapshot). */
function addressSnapshot(row) {
  const point = bool(row.is_meeting_point) ? ' [Titik temu COD]' : '';
  return `${row.label}: ${row.recipient_name} (${row.phone}), ${row.detail}, ${row.city_name}, ${row.province_name}${point}`.slice(
    0,
    255
  );
}

module.exports = { userSummary, productSummary, category, address, addressSnapshot };
