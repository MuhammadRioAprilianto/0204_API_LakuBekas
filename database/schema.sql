-- =====================================================================
-- Laku Bekas - skema database MySQL 8 (SRS Subbab 6.1)
-- Engine InnoDB, charset utf8mb4, relasi foreign key.
-- Entitas utama: users, products, offers, transactions.
-- Jalankan lewat: npm run db:init  (menghapus lalu membuat ulang semua tabel)
-- =====================================================================

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS notifications, reports, reviews, transactions, offer_messages, offers,
  favorites, product_images, products, addresses, categories, refresh_tokens, users;
SET FOREIGN_KEY_CHECKS = 1;

CREATE TABLE users (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name           VARCHAR(50)  NOT NULL,
  email          VARCHAR(100) NOT NULL,
  phone          VARCHAR(16)  NOT NULL,
  password_hash  VARCHAR(100) NOT NULL,
  role           ENUM('member','admin') NOT NULL DEFAULT 'member',
  avatar_url     VARCHAR(255) NULL,
  bio            VARCHAR(160) NULL,
  city           VARCHAR(80)  NULL,
  status         ENUM('active','suspended') NOT NULL DEFAULT 'active',
  suspend_reason VARCHAR(255) NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE refresh_tokens (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  jti         CHAR(36) NOT NULL,
  token_hash  CHAR(64) NOT NULL,
  expires_at  DATETIME NOT NULL,
  revoked_at  DATETIME NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_refresh_hash (token_hash),
  KEY idx_refresh_user (user_id),
  CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE categories (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(30) NOT NULL,
  slug        VARCHAR(40) NOT NULL,
  icon        VARCHAR(40) NOT NULL DEFAULT 'category',
  description VARCHAR(160) NULL,
  is_active   TINYINT(1) NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_categories_name (name),
  UNIQUE KEY uq_categories_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE addresses (
  id               INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id          INT UNSIGNED NOT NULL,
  label            VARCHAR(30) NOT NULL,
  recipient_name   VARCHAR(50) NOT NULL,
  phone            VARCHAR(16) NOT NULL,
  province_id      VARCHAR(10) NOT NULL,
  province_name    VARCHAR(60) NOT NULL,
  city_id          VARCHAR(10) NOT NULL,
  city_name        VARCHAR(80) NOT NULL,
  detail           VARCHAR(255) NOT NULL,
  is_meeting_point TINYINT(1) NOT NULL DEFAULT 0,
  is_default       TINYINT(1) NOT NULL DEFAULT 0,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_addresses_user (user_id),
  CONSTRAINT fk_addresses_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE products (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  seller_id      INT UNSIGNED NOT NULL,
  category_id    INT UNSIGNED NOT NULL,
  title          VARCHAR(80) NOT NULL,
  description    TEXT NOT NULL,
  price          DECIMAL(12,0) NOT NULL,
  `condition`    ENUM('like_new','good','fair') NOT NULL,
  is_negotiable  TINYINT(1) NOT NULL DEFAULT 1,
  city_name      VARCHAR(80) NOT NULL,
  status         ENUM('active','reserved','sold','archived','blocked') NOT NULL DEFAULT 'active',
  block_reason   VARCHAR(255) NULL,
  view_count     INT UNSIGNED NOT NULL DEFAULT 0,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  deleted_at     DATETIME NULL,
  KEY idx_products_status (status),
  KEY idx_products_category (category_id),
  KEY idx_products_seller (seller_id),
  KEY idx_products_title (title),
  CONSTRAINT fk_products_seller FOREIGN KEY (seller_id) REFERENCES users(id),
  CONSTRAINT fk_products_category FOREIGN KEY (category_id) REFERENCES categories(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE product_images (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id  INT UNSIGNED NOT NULL,
  image_url   VARCHAR(255) NOT NULL,
  sort_order  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  KEY idx_images_product (product_id),
  CONSTRAINT fk_images_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE favorites (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  product_id  INT UNSIGNED NOT NULL,
  note        VARCHAR(200) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_favorites (user_id, product_id),
  CONSTRAINT fk_favorites_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_favorites_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE offers (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  product_id     INT UNSIGNED NOT NULL,
  buyer_id       INT UNSIGNED NOT NULL,
  seller_id      INT UNSIGNED NOT NULL,
  offered_price  DECIMAL(12,0) NOT NULL,
  counter_price  DECIMAL(12,0) NULL,
  final_price    DECIMAL(12,0) NULL,
  status         ENUM('pending','countered','accepted','rejected','cancelled','expired') NOT NULL DEFAULT 'pending',
  expires_at     DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_offers_status (status),
  KEY idx_offers_buyer (buyer_id),
  KEY idx_offers_seller (seller_id),
  CONSTRAINT fk_offers_product FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_offers_buyer FOREIGN KEY (buyer_id) REFERENCES users(id),
  CONSTRAINT fk_offers_seller FOREIGN KEY (seller_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE offer_messages (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  offer_id    INT UNSIGNED NOT NULL,
  sender_id   INT UNSIGNED NULL,
  message     VARCHAR(500) NOT NULL,
  is_system   TINYINT(1) NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at     DATETIME NULL,
  KEY idx_messages_offer (offer_id),
  CONSTRAINT fk_messages_offer FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE CASCADE,
  CONSTRAINT fk_messages_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE transactions (
  id                INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  code              VARCHAR(20) NOT NULL,
  product_id        INT UNSIGNED NOT NULL,
  offer_id          INT UNSIGNED NULL,
  buyer_id          INT UNSIGNED NOT NULL,
  seller_id         INT UNSIGNED NOT NULL,
  address_id        INT UNSIGNED NULL,
  address_snapshot  VARCHAR(255) NOT NULL,
  final_price       DECIMAL(12,0) NOT NULL,
  handover_method   ENUM('cod','shipping') NOT NULL,
  payment_method    ENUM('cash','transfer') NOT NULL,
  meeting_time      DATETIME NOT NULL,
  note              VARCHAR(255) NULL,
  payment_proof_url VARCHAR(255) NULL,
  status            ENUM('waiting','confirmed','handover','completed','cancelled') NOT NULL DEFAULT 'waiting',
  cancel_reason     VARCHAR(255) NULL,
  cancelled_by      INT UNSIGNED NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_transactions_code (code),
  KEY idx_transactions_status (status),
  CONSTRAINT fk_trx_product FOREIGN KEY (product_id) REFERENCES products(id),
  CONSTRAINT fk_trx_offer FOREIGN KEY (offer_id) REFERENCES offers(id) ON DELETE SET NULL,
  CONSTRAINT fk_trx_buyer FOREIGN KEY (buyer_id) REFERENCES users(id),
  CONSTRAINT fk_trx_seller FOREIGN KEY (seller_id) REFERENCES users(id),
  CONSTRAINT fk_trx_address FOREIGN KEY (address_id) REFERENCES addresses(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reviews (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  transaction_id  INT UNSIGNED NOT NULL,
  reviewer_id     INT UNSIGNED NOT NULL,
  seller_id       INT UNSIGNED NOT NULL,
  rating          TINYINT UNSIGNED NOT NULL,
  comment         VARCHAR(500) NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_reviews_transaction (transaction_id),
  KEY idx_reviews_seller (seller_id),
  CONSTRAINT chk_reviews_rating CHECK (rating BETWEEN 1 AND 5),
  CONSTRAINT fk_reviews_trx FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
  CONSTRAINT fk_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id),
  CONSTRAINT fk_reviews_seller FOREIGN KEY (seller_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE reports (
  id           INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  reporter_id  INT UNSIGNED NOT NULL,
  product_id   INT UNSIGNED NOT NULL,
  reason       ENUM('fraud','prohibited','mismatch','duplicate','other') NOT NULL,
  description  VARCHAR(500) NOT NULL,
  status       ENUM('open','reviewed','resolved','rejected') NOT NULL DEFAULT 'open',
  admin_note   VARCHAR(255) NULL,
  handled_by   INT UNSIGNED NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_reports_status (status),
  CONSTRAINT fk_reports_reporter FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_reports_admin FOREIGN KEY (handled_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  user_id     INT UNSIGNED NOT NULL,
  type        VARCHAR(30) NOT NULL,
  title       VARCHAR(100) NOT NULL,
  body        VARCHAR(255) NOT NULL,
  ref_type    VARCHAR(20) NULL,
  ref_id      INT UNSIGNED NULL,
  is_read     TINYINT(1) NOT NULL DEFAULT 0,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_notifications_user (user_id, is_read),
  CONSTRAINT fk_notifications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
