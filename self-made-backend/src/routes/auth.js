// src/routes/auth.js
// POST /auth/guest       — create anonymous player, get JWT
// POST /auth/register    — register username + password
// POST /auth/login       — login, get JWT
// POST /auth/upgrade     — upgrade guest → registered (keep save)

import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuid } from 'uuid';
import { getDb } from '../db/schema.js';
import { signToken, requireAuth } from '../middleware/auth.js';

const router = Router();

// ── Guest login ──────────────────────────────────────────────────────────────
// Creates a temporary player with a generated username.
// The client should persist the returned token; if lost, the save is gone.
router.post('/guest', (req, res) => {
  const db = getDb();
  const id = uuid();
  const username = `Guest_${id.slice(0, 6)}`;

  db.prepare(`
    INSERT INTO players (id, username, is_guest)
    VALUES (?, ?, 1)
  `).run(id, username);

  const token = signToken({ id, username, isGuest: true });
  res.json({ token, player: { id, username, isGuest: true } });
});

// ── Register ─────────────────────────────────────────────────────────────────
router.post('/register', async (req, res) => {
  const { username, password, email } = req.body || {};

  if (!username || !password) {
    return res.status(400).json({ error: 'username and password required' });
  }
  if (username.length < 3 || username.length > 20) {
    return res.status(400).json({ error: 'username must be 3–20 characters' });
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
    return res.status(400).json({ error: 'username: letters, numbers, _ and - only' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'password must be at least 6 characters' });
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM players WHERE username = ?').get(username);
  if (existing) {
    return res.status(409).json({ error: 'Username already taken' });
  }

  const id = uuid();
  const hash = await bcrypt.hash(password, 10);

  db.prepare(`
    INSERT INTO players (id, username, email, password_hash, is_guest)
    VALUES (?, ?, ?, ?, 0)
  `).run(id, username, email || null, hash);

  const token = signToken({ id, username, isGuest: false });
  res.status(201).json({ token, player: { id, username, isGuest: false } });
});

// ── Login ────────────────────────────────────────────────────────────────────
router.post('/login', async (req, res) => {
  const { username, password } = req.body || {};

  if (!username || !password) {
    return res.status(400).json({ error: 'username and password required' });
  }

  const db = getDb();
  const player = db.prepare('SELECT * FROM players WHERE username = ?').get(username);

  if (!player || !player.password_hash) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  const valid = await bcrypt.compare(password, player.password_hash);
  if (!valid) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }

  db.prepare('UPDATE players SET last_seen = unixepoch() WHERE id = ?').run(player.id);

  const token = signToken({ id: player.id, username: player.username, isGuest: false });
  res.json({ token, player: { id: player.id, username: player.username, isGuest: false } });
});

// ── Upgrade guest → registered ───────────────────────────────────────────────
router.post('/upgrade', requireAuth, async (req, res) => {
  if (!req.player.isGuest) {
    return res.status(400).json({ error: 'Already a registered account' });
  }

  const { username, password, email } = req.body || {};

  if (!username || !password) {
    return res.status(400).json({ error: 'username and password required' });
  }
  if (username.length < 3 || username.length > 20) {
    return res.status(400).json({ error: 'username must be 3–20 characters' });
  }
  if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
    return res.status(400).json({ error: 'username: letters, numbers, _ and - only' });
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM players WHERE username = ? AND id != ?')
    .get(username, req.player.id);
  if (existing) {
    return res.status(409).json({ error: 'Username already taken' });
  }

  const hash = await bcrypt.hash(password, 10);

  db.prepare(`
    UPDATE players
    SET username = ?, email = ?, password_hash = ?, is_guest = 0, last_seen = unixepoch()
    WHERE id = ?
  `).run(username, email || null, hash, req.player.id);

  // Update leaderboard entry username too
  db.prepare('UPDATE leaderboard SET username = ? WHERE player_id = ?')
    .run(username, req.player.id);

  const token = signToken({ id: req.player.id, username, isGuest: false });
  res.json({ token, player: { id: req.player.id, username, isGuest: false } });
});

// ── Me (validate token + refresh) ────────────────────────────────────────────
router.get('/me', requireAuth, (req, res) => {
  const db = getDb();
  const player = db.prepare('SELECT id, username, is_guest, created_at FROM players WHERE id = ?')
    .get(req.player.id);

  if (!player) return res.status(404).json({ error: 'Player not found' });

  db.prepare('UPDATE players SET last_seen = unixepoch() WHERE id = ?').run(player.id);
  res.json({ player: { id: player.id, username: player.username, isGuest: !!player.is_guest } });
});

export default router;
