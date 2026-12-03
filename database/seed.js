/**
 * Data awal untuk pengembangan dan demo presentasi.
 * Pakai: npm run db:seed  (jalankan setelah npm run db:init) atau npm run db:reset
 *
 * Akun demo:
 *   Admin  : admin@lakubekas.id / admin12345
 *   Member : raka@mail.com      / rahasia123   (dan penjual lain dengan sandi yang sama)
 *
 * Skenario yang sudah tersedia untuk demo:
 * - Raka punya penawaran Menunggu (kipas), Ditawar Balik (sepeda), dan Diterima → transaksi Dikonfirmasi (kasur)
 * - Raka sudah menyelesaikan pembelian sepatu dan memberi ulasan
 * - Sari membeli dispenser milik Raka (Menunggu Konfirmasi); Nadia juga menawar dispenser itu
 *   → saat Raka mengonfirmasi, tawaran Nadia otomatis ditolak (REQ-OFR-10)
 * - Satu laporan iklan berstatus Terbuka untuk ditangani Admin
 */
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const mysql = require('mysql2/promise');
const env = require('../src/config/env');

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const ago = (ms) => new Date(Date.now() - ms);
const later = (ms) => new Date(Date.now() + ms);
const wibDate = (d) => new Date(d.getTime() + 7 * HOUR).toISOString().slice(0, 10).replace(/-/g, '');

const users = [
  { key: 'admin', name: 'Admin Laku Bekas', email: 'admin@lakubekas.id', phone: '081100000000', password: 'admin12345', role: 'admin', city: 'Kota Yogyakarta' },
  { key: 'raka', name: 'Raka Pratama', email: 'raka@mail.com', phone: '081234567890', password: 'rahasia123', role: 'member', city: 'Kab. Sleman', bio: 'Mahasiswa tingkat akhir, beres-beres kos sebelum wisuda.' },
  { key: 'dimas', name: 'Dimas Aryo', email: 'dimas.aryo@mail.com', phone: '081234567891', password: 'rahasia123', role: 'member', city: 'Kota Yogyakarta', bio: 'Jual barang kos, kondisi jujur sesuai foto.' },
  { key: 'sari', name: 'Sari Wulandari', email: 'sari.w@mail.com', phone: '081234567892', password: 'rahasia123', role: 'member', city: 'Kab. Sleman' },
  { key: 'nadia', name: 'Nadia Putri', email: 'nadia.p@mail.com', phone: '081234567893', password: 'rahasia123', role: 'member', city: 'Kota Yogyakarta' },
  { key: 'fajar', name: 'Fajar Nugroho', email: 'fajar.n@mail.com', phone: '081234567894', password: 'rahasia123', role: 'member', city: 'Kab. Bantul' },
];

const categories = [
  { key: 'elektronik', name: 'Elektronik', slug: 'elektronik', icon: 'devices', description: 'Elektronik rumah tangga dan gawai' },
  { key: 'perabot', name: 'Perabot Kos', slug: 'perabot-kos', icon: 'chair', description: 'Meja, lemari, kasur, rak' },
  { key: 'buku', name: 'Buku & Alat Tulis', slug: 'buku-alat-tulis', icon: 'menu_book', description: 'Buku kuliah dan perlengkapan belajar' },
  { key: 'fashion', name: 'Fashion', slug: 'fashion', icon: 'checkroom', description: 'Pakaian, tas, dan sepatu' },
  { key: 'hobi', name: 'Hobi & Olahraga', slug: 'hobi-olahraga', icon: 'pedal_bike', description: 'Sepeda, alat olahraga, alat musik' },
  { key: 'kendaraan', name: 'Kendaraan & Aksesoris', slug: 'kendaraan-aksesoris', icon: 'directions_car', description: 'Helm, aksesoris motor dan sepeda' },
  { key: 'lainnya', name: 'Lainnya', slug: 'lainnya', icon: 'category', description: 'Barang lain yang layak pakai' },
];

// [key, penjual, kategori, judul, harga, kondisi, nego, kota, status, gambar, hari lalu, deskripsi]
const products = [
  ['kipas', 'dimas', 'elektronik', 'Kipas Angin Miyako 16 inch', 150000, 'good', 1, 'Kota Yogyakarta', 'active', 'kipas', 1,
    'Kipas angin berdiri Miyako 16 inch, 3 kecepatan, masih kencang dan tidak berisik. Dipakai 1 tahun di kos.'],
  ['ricecooker', 'sari', 'elektronik', 'Rice Cooker Cosmos 1,8 Liter', 175000, 'like_new', 1, 'Kab. Sleman', 'active', 'ricecooker', 2,
    'Rice cooker Cosmos 1,8 L, baru dipakai 3 bulan. Lengkap dengan centong dan gelas takar, dus masih ada.'],
  ['meja', 'nadia', 'perabot', 'Meja Belajar Lipat Kayu', 120000, 'good', 1, 'Kota Yogyakarta', 'active', 'meja', 3,
    'Meja belajar lipat bahan kayu jati belanda, ukuran 80x40 cm. Ada sedikit goresan di permukaan, kaki kokoh.'],
  ['rak', 'fajar', 'perabot', 'Rak Buku 4 Susun', 85000, 'fair', 0, 'Kab. Bantul', 'active', 'rak', 4,
    'Rak buku 4 susun bahan particle board warna putih. Ada bekas lem di bagian belakang, masih kuat menahan buku.'],
  ['kasur', 'dimas', 'perabot', 'Kasur Busa Inoac 90x200', 250000, 'good', 1, 'Kota Yogyakarta', 'reserved', 'kasur', 6,
    'Kasur busa Inoac ukuran single 90x200 tebal 15 cm. Sarung kasur baru dicuci, tidak ada noda.'],
  ['kalkulus', 'sari', 'buku', 'Buku Kalkulus Purcell Jilid 1', 60000, 'good', 1, 'Kab. Sleman', 'active', 'kalkulus', 5,
    'Buku Kalkulus Purcell edisi 9 jilid 1 terjemahan. Ada sedikit stabilo di bab 2 dan 3, halaman lengkap.'],
  ['android', 'nadia', 'buku', 'Paket Buku Pemrograman Android', 140000, 'like_new', 1, 'Kota Yogyakarta', 'active', 'android', 2,
    'Paket 3 buku: Kotlin dasar, Jetpack Compose, dan arsitektur aplikasi Android. Semua masih bersih tanpa coretan.'],
  ['hoodie', 'fajar', 'fashion', 'Jaket Hoodie Uniqlo Size L', 180000, 'like_new', 1, 'Kab. Bantul', 'active', 'hoodie', 1,
    'Hoodie Uniqlo warna hitam size L, dipakai kurang dari 5 kali. Tidak pudar dan tidak ada bulu-bulu.'],
  ['sneakers', 'dimas', 'fashion', 'Sepatu Sneakers Compass 42', 300000, 'good', 1, 'Kota Yogyakarta', 'sold', 'sneakers', 14,
    'Sepatu Compass Gazelle Low hitam ukuran 42. Sol masih tebal, insole sudah dicuci.'],
  ['sepeda', 'sari', 'hobi', 'Sepeda Lipat Element 20 inch', 1250000, 'good', 1, 'Kab. Sleman', 'active', 'sepeda', 3,
    'Sepeda lipat Element Police 20 inch, 7 speed. Rem pakem, ban baru diganti bulan lalu. Cocok untuk ke kampus.'],
  ['gitar', 'nadia', 'hobi', 'Gitar Akustik Yamaha F310', 900000, 'good', 1, 'Kota Yogyakarta', 'active', 'gitar', 7,
    'Gitar akustik Yamaha F310 original, senar baru diganti. Bonus softcase dan capo.'],
  ['helm', 'fajar', 'kendaraan', 'Helm Bogo Retro Hitam', 135000, 'good', 1, 'Kab. Bantul', 'active', 'helm', 2,
    'Helm Bogo retro warna hitam doff ukuran L, kaca datar bening. Busa dalam masih empuk.'],
  ['dispenser', 'raka', 'elektronik', 'Dispenser Air Miyako', 95000, 'fair', 1, 'Kab. Sleman', 'active', 'dispenser', 4,
    'Dispenser Miyako panas-normal. Fungsi normal, ada sedikit kusam di bodi depan. Dijual karena pindah kos.'],
  ['lampu', 'raka', 'lainnya', 'Lampu Belajar LED Lipat', 45000, 'like_new', 1, 'Kab. Sleman', 'archived', 'lampu', 9,
    'Lampu belajar LED dengan 3 tingkat kecerahan, bisa dilipat. Kabel USB lengkap.'],
  ['iphone', 'fajar', 'elektronik', 'iPhone 13 128GB Murah Meriah', 2500000, 'like_new', 1, 'Kab. Bantul', 'active', 'iphone', 1,
    'iPhone 13 128GB mulus, harga miring karena butuh cepat. Transfer dulu baru dikirim, tidak bisa COD.'],
];

async function main() {
  const conn = await mysql.createConnection({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: env.db.database,
    timezone: '+07:00',
  });
  await conn.query("SET time_zone = '+07:00'");

  const userId = {};
  for (const u of users) {
    const hash = await bcrypt.hash(u.password, 10);
    const [r] = await conn.execute(
      'INSERT INTO users (name, email, phone, password_hash, role, city, bio, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [u.name, u.email, u.phone, hash, u.role, u.city, u.bio || null, ago(60 * DAY)]
    );
    userId[u.key] = r.insertId;
  }

  const categoryId = {};
  for (const c of categories) {
    const [r] = await conn.execute('INSERT INTO categories (name, slug, icon, description) VALUES (?, ?, ?, ?)', [
      c.name,
      c.slug,
      c.icon,
      c.description,
    ]);
    categoryId[c.key] = r.insertId;
  }

  // Salin foto contoh ke folder uploads/products
  const imageDir = path.join(env.uploadDir, 'products');
  fs.mkdirSync(imageDir, { recursive: true });
  const productId = {};
  for (const [key, seller, cat, title, price, condition, nego, city, status, img, days, description] of products) {
    const createdAt = ago(days * DAY);
    const [r] = await conn.execute(
      `INSERT INTO products (seller_id, category_id, title, description, price, \`condition\`, is_negotiable, city_name, status,
         view_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId[seller], categoryId[cat], title, description, price, condition, nego, city, status,
        Math.floor(Math.random() * 60) + 5, createdAt, createdAt]
    );
    productId[key] = r.insertId;
    for (let i = 1; i <= 2; i += 1) {
      const file = `seed-${img}-${i}.jpg`;
      fs.copyFileSync(path.join(__dirname, 'seed-images', `${img}-${i}.jpg`), path.join(imageDir, file));
      await conn.execute('INSERT INTO product_images (product_id, image_url, sort_order) VALUES (?, ?, ?)', [
        r.insertId,
        `/uploads/products/${file}`,
        i - 1,
      ]);
    }
  }

  // Alamat
  const addr = async (owner, label, recipient, phone, provId, provName, cityId, cityName, detail, meeting, isDefault) => {
    const [r] = await conn.execute(
      `INSERT INTO addresses (user_id, label, recipient_name, phone, province_id, province_name, city_id, city_name, detail,
         is_meeting_point, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [userId[owner], label, recipient, phone, provId, provName, cityId, cityName, detail, meeting, isDefault]
    );
    return { id: r.insertId, snapshot: `${label}: ${recipient} (${phone}), ${detail}, ${cityName}, ${provName}${meeting ? ' [Titik temu COD]' : ''}` };
  };
  const rakaKos = await addr('raka', 'Kos', 'Raka Pratama', '081234567890', '34', 'Daerah Istimewa Yogyakarta', '3404', 'Kab. Sleman',
    'Jl. Kaliurang Km 5, Gang Pandega No. 12, Caturtunggal', 0, 1);
  const rakaKampus = await addr('raka', 'Kampus', 'Raka Pratama', '081234567890', '34', 'Daerah Istimewa Yogyakarta', '3404', 'Kab. Sleman',
    'Depan perpustakaan pusat, Jl. Tri Dharma, Bulaksumur', 1, 0);
  const sariRumah = await addr('sari', 'Rumah', 'Sari Wulandari', '081234567892', '34', 'Daerah Istimewa Yogyakarta', '3404', 'Kab. Sleman',
    'Perum Griya Asri Blok C-7, Jl. Palagan Km 8, Sariharjo', 0, 1);
  await addr('dimas', 'Kos', 'Dimas Aryo', '081234567891', '34', 'Daerah Istimewa Yogyakarta', '3471', 'Kota Yogyakarta',
    'Jl. Prawirotaman II No. 21, Brontokusuman, Mergangsan', 1, 1);

  const message = (offerId, sender, text, at, system = false) =>
    conn.execute('INSERT INTO offer_messages (offer_id, sender_id, message, is_system, created_at) VALUES (?, ?, ?, ?, ?)', [
      offerId,
      system ? null : userId[sender],
      text,
      system ? 1 : 0,
      at,
    ]);
  const notif = (user, type, title, body, refType, refId, at, isRead = 1) =>
    conn.execute(
      'INSERT INTO notifications (user_id, type, title, body, ref_type, ref_id, is_read, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [userId[user], type, title, body, refType, refId, isRead, at]
    );
  const offer = async (product, buyer, seller, offered, counter, final, status, created, expires) => {
    const [r] = await conn.execute(
      `INSERT INTO offers (product_id, buyer_id, seller_id, offered_price, counter_price, final_price, status, expires_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [productId[product], userId[buyer], userId[seller], offered, counter, final, status, expires, created, created]
    );
    return r.insertId;
  };

  // Penawaran 1: Raka → kipas (Menunggu)
  const o1 = await offer('kipas', 'raka', 'dimas', 120000, null, null, 'pending', ago(5 * HOUR), later(67 * HOUR));
  await message(o1, null, 'Raka Pratama menawar Rp120.000.', ago(5 * HOUR), true);
  await message(o1, 'raka', 'Halo Kak, kipasnya masih ada? Kalau 120 ribu boleh? Bisa COD di UGM.', ago(5 * HOUR));
  await notif('dimas', 'offer_new', 'Penawaran baru', 'Raka Pratama menawar Kipas Angin Miyako 16 inch seharga Rp120.000.', 'offer', o1, ago(5 * HOUR), 0);

  // Penawaran 2: Raka → sepeda (Ditawar Balik)
  const o2 = await offer('sepeda', 'raka', 'sari', 1000000, 1150000, null, 'countered', ago(30 * HOUR), null);
  await message(o2, null, 'Raka Pratama menawar Rp1.000.000.', ago(30 * HOUR), true);
  await message(o2, 'raka', 'Kak, sepedanya 1 juta boleh?', ago(30 * HOUR));
  await message(o2, null, 'Sari Wulandari menawar balik Rp1.150.000.', ago(20 * HOUR), true);
  await message(o2, 'sari', 'Ban baru ganti Kak, paling mentok 1,15 ya.', ago(20 * HOUR));
  await notif('raka', 'offer_counter', 'Penjual menawar balik', 'Sepeda Lipat Element 20 inch: Sari Wulandari menawar balik Rp1.150.000.', 'offer', o2, ago(20 * HOUR), 0);

  // Penawaran 3: Raka → kasur (Diterima) → transaksi Dikonfirmasi
  const o3 = await offer('kasur', 'raka', 'dimas', 225000, null, 225000, 'accepted', ago(3 * DAY), ago(1 * DAY));
  await message(o3, null, 'Raka Pratama menawar Rp225.000.', ago(3 * DAY), true);
  await message(o3, null, 'Dimas Aryo menerima tawaran Rp225.000.', ago(3 * DAY - 2 * HOUR), true);
  await message(o3, 'dimas', 'Siap, ambil di kos saya ya. Kabari jamnya.', ago(3 * DAY - 2 * HOUR));
  await notif('raka', 'offer_accept', 'Tawaranmu diterima', 'Kasur Busa Inoac 90x200: Dimas Aryo menerima tawaran Rp225.000.', 'offer', o3, ago(3 * DAY - 2 * HOUR));

  // Penawaran 4: Nadia → dispenser milik Raka (Menunggu)
  const o4 = await offer('dispenser', 'nadia', 'raka', 80000, null, null, 'pending', ago(3 * HOUR), later(69 * HOUR));
  await message(o4, null, 'Nadia Putri menawar Rp80.000.', ago(3 * HOUR), true);
  await notif('raka', 'offer_new', 'Penawaran baru', 'Nadia Putri menawar Dispenser Air Miyako seharga Rp80.000.', 'offer', o4, ago(3 * HOUR), 0);

  // Penawaran 5: Fajar → paket buku Nadia (Ditolak)
  const o5 = await offer('android', 'fajar', 'nadia', 70000, null, null, 'rejected', ago(2 * DAY), null);
  await message(o5, null, 'Fajar Nugroho menawar Rp70.000.', ago(2 * DAY), true);
  await message(o5, null, 'Nadia Putri menolak tawaran.', ago(2 * DAY - 3 * HOUR), true);

  const trx = async (code, product, offerId, buyer, seller, address, price, handover, payment, meeting, status, created, note) => {
    const [r] = await conn.execute(
      `INSERT INTO transactions (code, product_id, offer_id, buyer_id, seller_id, address_id, address_snapshot, final_price,
         handover_method, payment_method, meeting_time, note, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [code, productId[product], offerId, userId[buyer], userId[seller], address.id, address.snapshot, price, handover, payment,
        meeting, note, status, created, created]
    );
    return r.insertId;
  };

  // Transaksi 1: sepatu (Selesai) + ulasan
  const t1Created = ago(12 * DAY);
  const t1 = await trx(`LB-${wibDate(t1Created)}-0001`, 'sneakers', null, 'raka', 'dimas', rakaKampus, 300000, 'cod', 'cash',
    ago(11 * DAY), 'completed', t1Created, 'Ketemu setelah kelas jam 3 sore.');
  await notif('dimas', 'trx_created', 'Transaksi baru menunggu konfirmasi', 'Raka Pratama membeli Sepatu Sneakers Compass 42.', 'transaction', t1, t1Created);
  await notif('raka', 'trx_confirmed', 'Transaksi dikonfirmasi', 'Penjual mengonfirmasi pesananmu.', 'transaction', t1, ago(12 * DAY - 2 * HOUR));
  await notif('raka', 'trx_handover', 'Barang siap diserahkan', 'Penjual menandai barang siap bertemu.', 'transaction', t1, ago(11 * DAY));
  await notif('dimas', 'trx_completed', 'Transaksi selesai', 'Pembeli sudah menerima barang.', 'transaction', t1, ago(11 * DAY - 2 * HOUR));
  await conn.execute('INSERT INTO reviews (transaction_id, reviewer_id, seller_id, rating, comment, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    t1, userId.raka, userId.dimas, 5, 'Sepatu sesuai deskripsi, penjual ramah dan tepat waktu. Recommended!', ago(10 * DAY), ago(10 * DAY),
  ]);
  await notif('dimas', 'review_new', 'Ulasan baru', 'Raka Pratama memberi 5 bintang.', 'transaction', t1, ago(10 * DAY));

  // Transaksi 2: kasur dari penawaran o3 (Dikonfirmasi)
  const t2Created = ago(2 * DAY);
  const t2 = await trx(`LB-${wibDate(t2Created)}-0001`, 'kasur', o3, 'raka', 'dimas', rakaKos, 225000, 'cod', 'cash',
    later(2 * DAY), 'confirmed', t2Created, 'Tolong dibungkus plastik ya.');
  await notif('dimas', 'trx_created', 'Transaksi baru menunggu konfirmasi', 'Raka Pratama membeli Kasur Busa Inoac 90x200.', 'transaction', t2, t2Created);
  await notif('raka', 'trx_confirmed', 'Transaksi dikonfirmasi', 'Penjual mengonfirmasi pesananmu.', 'transaction', t2, ago(2 * DAY - 3 * HOUR), 0);

  // Transaksi 3: Sari membeli dispenser milik Raka (Menunggu Konfirmasi)
  const t3Created = ago(1 * HOUR);
  const t3 = await trx(`LB-${wibDate(t3Created)}-0001`, 'dispenser', null, 'sari', 'raka', sariRumah, 95000, 'cod', 'transfer',
    later(1 * DAY), 'waiting', t3Created, null);
  await notif('raka', 'trx_created', 'Transaksi baru menunggu konfirmasi', 'Sari Wulandari membeli Dispenser Air Miyako seharga Rp95.000.', 'transaction', t3, t3Created, 0);

  // Favorit Raka
  await conn.execute('INSERT INTO favorites (user_id, product_id, note) VALUES (?, ?, ?), (?, ?, ?)', [
    userId.raka, productId.gitar, 'Tunggu gajian', userId.raka, productId.hoodie, null,
  ]);

  // Laporan terbuka untuk didemokan Admin
  const [rep] = await conn.execute(
    'INSERT INTO reports (reporter_id, product_id, reason, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    [userId.raka, productId.iphone, 'fraud', 'Harga terlalu murah dan penjual meminta transfer dulu tanpa COD. Patut dicurigai penipuan.', ago(2 * HOUR), ago(2 * HOUR)]
  );
  await notif('admin', 'report_new', 'Laporan iklan baru', 'iPhone 13 128GB Murah Meriah dilaporkan: Penipuan.', 'report', rep.insertId, ago(2 * HOUR), 0);

  await conn.end();
  console.log(
    `Seed selesai: ${users.length} pengguna, ${categories.length} kategori, ${products.length} barang, 5 penawaran, 3 transaksi, 1 ulasan, 1 laporan.`
  );
}

main().catch((err) => {
  console.error('Gagal seed:', err.message);
  process.exit(1);
});
