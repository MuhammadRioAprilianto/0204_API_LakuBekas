const express = require('express');
const pool = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const AppError = require('../utils/AppError');
const { ok } = require('../utils/response');
const { authenticate, optionalAuth, requireRole } = require('../middleware/auth');
const { imageUpload } = require('../middleware/upload');

const users = require('../controllers/user.controller');
const addresses = require('../controllers/address.controller');
const categories = require('../controllers/category.controller');
const products = require('../controllers/product.controller');
const favorites = require('../controllers/favorite.controller');
const offers = require('../controllers/offer.controller');
const transactions = require('../controllers/transaction.controller');
const reviews = require('../controllers/review.controller');
const reports = require('../controllers/report.controller');
const notifications = require('../controllers/notification.controller');
const admin = require('../controllers/admin.controller');

const router = express.Router();
const h = asyncHandler;
const member = [authenticate, requireRole('member')];
const adminOnly = [authenticate, requireRole('admin')];

const productImages = imageUpload('products');
const avatarImage = imageUpload('avatars');
const paymentImage = imageUpload('payments');

// Semua parameter :id harus bilangan bulat positif; selain itu 404
router.param('id', (req, res, next, value) => {
  if (!/^[1-9][0-9]{0,9}$/.test(value)) return next(new AppError(404, 'Data tidak ditemukan.'));
  return next();
});

// GET /api/v1/health - cek server dan koneksi database
router.get(
  '/health',
  h(async (req, res) => {
    await pool.query('SELECT 1');
    ok(res, { status: 'ok', database: 'connected', time: new Date().toISOString() }, 'Server berjalan.');
  })
);

router.use('/auth', require('./auth.routes'));

// ---------- Profil & profil publik (3.3) ----------
router.put('/users/me', authenticate, h(users.updateMe));
router.post('/users/me/avatar', authenticate, avatarImage.single('avatar'), h(users.uploadAvatar));
router.get('/users/:id', optionalAuth, h(users.publicProfile));

// ---------- Alamat (3.3, CRUDS) ----------
router.get('/addresses', ...member, h(addresses.list));
router.post('/addresses', ...member, h(addresses.create));
router.get('/addresses/:id', ...member, h(addresses.detail));
router.put('/addresses/:id', ...member, h(addresses.update));
router.delete('/addresses/:id', ...member, h(addresses.remove));

// ---------- Kategori (3.4, CRUDS) ----------
router.get('/categories', optionalAuth, h(categories.list));
router.get('/categories/:id', optionalAuth, h(categories.detail));
router.post('/categories', ...adminOnly, h(categories.create));
router.put('/categories/:id', ...adminOnly, h(categories.update));
router.delete('/categories/:id', ...adminOnly, h(categories.remove));

// ---------- Barang / iklan (3.5, 3.6, CRUDS) ----------
router.get('/products', optionalAuth, h(products.search));
router.get('/products/mine', ...member, h(products.mine)); // harus sebelum /products/:id
router.get('/products/:id', optionalAuth, h(products.detail));
router.post('/products', ...member, productImages.array('images', 5), h(products.create));
router.put('/products/:id', ...member, productImages.array('images', 5), h(products.update));
router.patch('/products/:id/archive', ...member, h(products.archive));
router.delete('/products/:id', ...member, h(products.remove));

// ---------- Favorit (3.7, CRUDS) ----------
router.get('/favorites', ...member, h(favorites.list));
router.post('/favorites', ...member, h(favorites.create));
router.put('/favorites/:id', ...member, h(favorites.update));
router.delete('/favorites/:id', ...member, h(favorites.remove));

// ---------- Penawaran & negosiasi (3.8, CRUDS) ----------
router.get('/offers', ...member, h(offers.list));
router.post('/offers', ...member, h(offers.create));
router.get('/offers/:id', ...member, h(offers.detail));
router.put('/offers/:id', ...member, h(offers.update));
router.delete('/offers/:id', ...member, h(offers.cancel));
router.patch('/offers/:id/respond', ...member, h(offers.respond));
router.get('/offers/:id/messages', ...member, h(offers.messages));
router.post('/offers/:id/messages', ...member, h(offers.sendMessage));

// ---------- Transaksi (3.9, CRUDS) ----------
router.get('/transactions', ...member, h(transactions.list));
router.post('/transactions', ...member, h(transactions.create));
router.get('/transactions/:id', ...member, h(transactions.detail));
router.put('/transactions/:id', ...member, h(transactions.update));
router.patch('/transactions/:id/status', ...member, h(transactions.changeStatus));
router.post('/transactions/:id/payment-proof', ...member, paymentImage.single('proof'), h(transactions.uploadPaymentProof));
router.delete('/transactions/:id', ...member, h(transactions.cancel));

// ---------- Ulasan (3.10, CRUDS) ----------
router.get('/reviews', optionalAuth, h(reviews.list));
router.post('/reviews', ...member, h(reviews.create));
router.put('/reviews/:id', ...member, h(reviews.update));
router.delete('/reviews/:id', ...member, h(reviews.remove));

// ---------- Laporan & moderasi (3.11, CRUDS) — Member dan Admin ----------
router.get('/reports', authenticate, h(reports.list));
router.post('/reports', ...member, h(reports.create));
router.get('/reports/:id', authenticate, h(reports.detail));
router.put('/reports/:id', authenticate, h(reports.update));
router.delete('/reports/:id', authenticate, h(reports.remove));

// ---------- Notifikasi (3.12) ----------
router.get('/notifications', authenticate, h(notifications.list));
router.patch('/notifications/read-all', authenticate, h(notifications.markAllRead)); // sebelum /:id/read
router.patch('/notifications/:id/read', authenticate, h(notifications.markRead));

// ---------- Admin (3.11, 3.14) — REQ-ROLE-04: 403 bila bukan admin ----------
router.get('/admin/stats', ...adminOnly, h(admin.stats));
router.get('/admin/users', ...adminOnly, h(admin.users));
router.patch('/admin/users/:id/status', ...adminOnly, h(admin.setUserStatus));
router.patch('/admin/products/:id/block', ...adminOnly, h(admin.blockProduct));

module.exports = router;
