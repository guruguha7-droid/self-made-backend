// src/index.js
// Self-Made backend — Express + SQLite

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

import authRouter        from './routes/auth.js';
import savesRouter       from './routes/saves.js';
import leaderboardRouter from './routes/leaderboard.js';
import eventsRouter      from './routes/events.js';

import { generalLimiter, authLimiter, saveLimiter, lbReadLimiter } from './middleware/rateLimit.js';
import { getDb } from './db/schema.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ── Ensure data dir exists ──────────────────────────────────────────────────
const dataDir = path.join(__dirname, '../data');
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

// ── App ─────────────────────────────────────────────────────────────────────
const app  = express();
const PORT = process.env.PORT || 3001;

// Trust proxy if behind nginx / Render / Railway etc.
app.set('trust proxy', 1);

// ── Middleware ──────────────────────────────────────────────────────────────
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',   // tighten in prod: 'https://yourapp.com'
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json({ limit: '2mb' }));   // saves can be ~100–500KB
app.use(generalLimiter);

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ ok: true, ts: Date.now() });
});

// ── Routes ───────────────────────────────────────────────────────────────────
app.use('/auth',        authLimiter,   authRouter);
app.use('/saves',       saveLimiter,   savesRouter);
app.use('/leaderboard', lbReadLimiter, leaderboardRouter);
app.use('/events',                     eventsRouter);

// ── 404 ──────────────────────────────────────────────────────────────────────
app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

// ── Error handler ─────────────────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('[Error]', err.message);
  res.status(500).json({ error: 'Internal server error' });
});

// ── Boot ─────────────────────────────────────────────────────────────────────
// Trigger DB init on startup
getDb();

app.listen(PORT, () => {
  console.log(`Self-Made backend running on port ${PORT}`);
  console.log(`  DB: ${process.env.DB_PATH || 'data/selfmade.db'}`);
});
