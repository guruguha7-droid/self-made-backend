// src/routes/events.js
// POST /events        — log a game event (buy, sell, milestone, etc.)
// GET  /events        — get caller's recent event history

import { Router } from 'express';
import { getDb } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

const ALLOWED_TYPES = new Set([
  'buy_stock', 'sell_stock',
  'buy_fund', 'sell_fund',
  'buy_property', 'sell_property',
  'buy_crypto', 'sell_crypto',
  'take_loan', 'repay_loan',
  'start_business', 'ipo',
  'pay_expense', 'skip_expense',
  'collect_income',
  'bankruptcy', 'win',
  'milestone',          // net worth milestones
  'regime_change',      // macro regime shift
]);

// ── Log event ────────────────────────────────────────────────────────────────
router.post('/', (req, res) => {
  const { week, type, payload } = req.body || {};

  if (!type || !ALLOWED_TYPES.has(type)) {
    return res.status(400).json({ error: `Unknown event type: ${type}` });
  }
  if (typeof week !== 'number') {
    return res.status(400).json({ error: 'week is required' });
  }

  const db = getDb();
  db.prepare(`
    INSERT INTO events (player_id, week, event_type, payload)
    VALUES (?, ?, ?, ?)
  `).run(req.player.id, week, type, payload ? JSON.stringify(payload) : null);

  res.status(201).json({ ok: true });
});

// ── Batch log (multiple events in one request) ───────────────────────────────
router.post('/batch', (req, res) => {
  const { events } = req.body || {};
  if (!Array.isArray(events) || events.length === 0) {
    return res.status(400).json({ error: 'events array required' });
  }
  if (events.length > 50) {
    return res.status(400).json({ error: 'Max 50 events per batch' });
  }

  const db = getDb();
  const insert = db.prepare(`
    INSERT INTO events (player_id, week, event_type, payload)
    VALUES (?, ?, ?, ?)
  `);

  const insertMany = db.transaction((evts) => {
    for (const ev of evts) {
      if (!ev.type || !ALLOWED_TYPES.has(ev.type)) continue;
      if (typeof ev.week !== 'number') continue;
      insert.run(
        req.player.id,
        ev.week,
        ev.type,
        ev.payload ? JSON.stringify(ev.payload) : null
      );
    }
  });

  insertMany(events);
  res.status(201).json({ ok: true });
});

// ── Get event history ────────────────────────────────────────────────────────
router.get('/', (req, res) => {
  const limit = Math.min(parseInt(req.query.limit) || 100, 500);
  const offset = parseInt(req.query.offset) || 0;

  const db = getDb();
  const rows = db.prepare(`
    SELECT id, week, event_type AS type, payload, occurred_at
    FROM events
    WHERE player_id = ?
    ORDER BY occurred_at DESC
    LIMIT ? OFFSET ?
  `).all(req.player.id, limit, offset);

  const events = rows.map(r => ({
    ...r,
    payload: r.payload ? JSON.parse(r.payload) : null,
  }));

  res.json({ events });
});

export default router;
