// src/routes/saves.js
// GET  /saves           — load active save (slot 1)
// PUT  /saves           — upsert save (called every week tick)
// DELETE /saves         — wipe save (new game)

import { Router } from 'express';
import { v4 as uuid } from 'uuid';
import { getDb } from '../db/schema.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// All save routes require auth
router.use(requireAuth);

// ── Load save ────────────────────────────────────────────────────────────────
router.get('/', (req, res) => {
  const db = getDb();
  const save = db.prepare(`
    SELECT id, slot, week, age, net_worth, cash, state_json, saved_at
    FROM saves
    WHERE player_id = ? AND slot = 1
  `).get(req.player.id);

  if (!save) {
    return res.status(404).json({ error: 'No save found' });
  }

  let state;
  try {
    state = JSON.parse(save.state_json);
  } catch {
    return res.status(500).json({ error: 'Save data corrupted' });
  }

  res.json({
    id: save.id,
    slot: save.slot,
    week: save.week,
    age: save.age,
    netWorth: save.net_worth,
    cash: save.cash,
    savedAt: save.saved_at,
    state,
  });
});

// ── Upsert save ──────────────────────────────────────────────────────────────
// Called automatically each week tick from the frontend.
// Sends the full state object; we extract summary fields for fast queries.
router.put('/', (req, res) => {
  const { state } = req.body || {};

  if (!state || typeof state !== 'object') {
    return res.status(400).json({ error: 'state object required' });
  }

  // Validate the minimum required fields exist
  const { week, age, cash, netWorth } = state;
  if (typeof week !== 'number' || typeof cash !== 'number') {
    return res.status(400).json({ error: 'state.week and state.cash are required' });
  }

  // Rough size guard — prevent abuse (state should be well under 1MB)
  const json = JSON.stringify(state);
  if (json.length > 2_000_000) {
    return res.status(413).json({ error: 'Save data too large' });
  }

  const db = getDb();
  const saveId = uuid();

  db.prepare(`
    INSERT INTO saves (id, player_id, slot, week, age, net_worth, cash, state_json, saved_at)
    VALUES (?, ?, 1, ?, ?, ?, ?, ?, unixepoch())
    ON CONFLICT(player_id, slot) DO UPDATE SET
      id         = excluded.id,
      week       = excluded.week,
      age        = excluded.age,
      net_worth  = excluded.net_worth,
      cash       = excluded.cash,
      state_json = excluded.state_json,
      saved_at   = unixepoch()
  `).run(saveId, req.player.id, week, age ?? 25, netWorth ?? cash, cash, json);

  res.json({ ok: true, savedAt: Math.floor(Date.now() / 1000) });
});

// ── Delete save (new game) ───────────────────────────────────────────────────
router.delete('/', (req, res) => {
  const db = getDb();
  db.prepare('DELETE FROM saves WHERE player_id = ? AND slot = 1').run(req.player.id);
  res.json({ ok: true });
});

export default router;
