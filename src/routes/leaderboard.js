// src/routes/leaderboard.js
// GET  /leaderboard           — top 100 + caller's rank
// PUT  /leaderboard           — upsert caller's score (called with save)
// GET  /leaderboard/rank      — just the caller's current rank + percentile

import { Router } from 'express';
import { getDb } from '../db/schema.js';
import { requireAuth, optionalAuth } from '../middleware/auth.js';

const router = Router();

// ── Get leaderboard ──────────────────────────────────────────────────────────
// Public read — but if a valid token is present, also returns caller's rank.
router.get('/', optionalAuth, (req, res) => {
  const db = getDb();

  // Top 100 entries
  const entries = db.prepare(`
    SELECT
      ROW_NUMBER() OVER (ORDER BY net_worth DESC) AS rank,
      player_id,
      username,
      net_worth,
      cash,
      week,
      age,
      updated_at
    FROM leaderboard
    ORDER BY net_worth DESC
    LIMIT 100
  `).all();

  // Total player count (for percentile calc)
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM leaderboard').get();

  let myEntry = null;
  if (req.player) {
    myEntry = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM leaderboard WHERE net_worth > l.net_worth) + 1 AS rank,
        (SELECT COUNT(*) FROM leaderboard WHERE net_worth < l.net_worth) * 100 / MAX(1, ?) AS percentile,
        l.net_worth, l.cash, l.week, l.age, l.updated_at
      FROM leaderboard l
      WHERE l.player_id = ?
    `).get(total, req.player.id);
  }

  res.json({ entries, total, myEntry });
});

// ── Upsert score ─────────────────────────────────────────────────────────────
// Only updates if the new net_worth is HIGHER than the stored one.
// Called automatically alongside saves.
router.put('/', requireAuth, (req, res) => {
  const { netWorth, cash, week, age, name } = req.body || {};

  if (typeof netWorth !== 'number' || typeof week !== 'number') {
    return res.status(400).json({ error: 'netWorth and week are required' });
  }

  const db = getDb();

  // Get player's username
  const player = db.prepare('SELECT username FROM players WHERE id = ?').get(req.player.id);
  if (!player) return res.status(404).json({ error: 'Player not found' });

  // Use display name if provided, otherwise fall back to stored username
  const displayName = (name && typeof name === 'string' && name.trim().length > 0)
    ? name.trim().slice(0, 20) : player.username;

  // Upsert — only upgrade if new score is higher
  db.prepare(`
    INSERT INTO leaderboard (player_id, username, net_worth, cash, week, age, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, unixepoch())
    ON CONFLICT(player_id) DO UPDATE SET
      username   = excluded.username,
      net_worth  = MAX(net_worth, excluded.net_worth),
      cash       = CASE WHEN excluded.net_worth >= net_worth THEN excluded.cash ELSE cash END,
      week       = CASE WHEN excluded.net_worth >= net_worth THEN excluded.week ELSE week END,
      age        = CASE WHEN excluded.net_worth >= net_worth THEN excluded.age  ELSE age  END,
      updated_at = CASE WHEN excluded.net_worth >= net_worth THEN unixepoch()   ELSE updated_at END
  `).run(req.player.id, displayName, netWorth, cash ?? 0, week, age ?? 25);

  // Return caller's current rank
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM leaderboard').get();
  const rank = db.prepare(`
    SELECT COUNT(*) + 1 AS rank FROM leaderboard WHERE net_worth > ?
  `).get(netWorth).rank;
  const percentile = Math.round(((total - rank) / Math.max(1, total)) * 100);

  res.json({ ok: true, rank, total, percentile });
});

// ── My rank only ─────────────────────────────────────────────────────────────
router.get('/rank', requireAuth, (req, res) => {
  const db = getDb();
  const { total } = db.prepare('SELECT COUNT(*) AS total FROM leaderboard').get();

  const entry = db.prepare(`
    SELECT net_worth, week, age FROM leaderboard WHERE player_id = ?
  `).get(req.player.id);

  if (!entry) return res.json({ rank: null, total, percentile: null });

  const rank = db.prepare(`
    SELECT COUNT(*) + 1 AS rank FROM leaderboard WHERE net_worth > ?
  `).get(entry.net_worth).rank;
  const percentile = Math.round(((total - rank) / Math.max(1, total)) * 100);

  res.json({ rank, total, percentile, netWorth: entry.net_worth });
});

export default router;
