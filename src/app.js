const express = require('express');
const cors = require('cors');
const env = require('./config/env');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.set('trust proxy', false);
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Gambar hasil unggahan (foto barang, avatar, bukti transfer) - dipakai mulai Fase 2
app.use('/uploads', express.static(env.uploadDir, { maxAge: '7d' }));

app.use('/api/v1', routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
