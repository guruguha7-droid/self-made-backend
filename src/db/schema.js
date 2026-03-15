// src/db/schema.js
// SQLite schema + initialization via better-sqlite3

import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../../data/selfmade.db');

let db;

export function getDb() {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');   // concurrent reads + writes
    db.pragma('foreign_keys = ON');
    initSchema(db);
  }
  return db;
}

function initSchema(db) {
  db.exec(`

    -- ── Players ───────────────────────────────────────────────────────────
    CREATE TABLE IF NOT EXISTS players (
      id          TEXT PRIMARY KEY,               -- uuid
      username    TEXT UNIQUE NOT NULL,
      email       TEXT UNIQUE,
      password_hash TEXT,                         -- null = guest/anonymous
      created_at  INTEGER NOT NULL DEFAULT (unixepoch()),
      last_seen   INTEGER NOT NULL DEFAULT (unixepoch()),
      is_guest    INTEGER NOT NULL DEFAULT 1       -- 0 = registered
    );

    CREATE INDEX IF NOT EXISTS idx_players_username ON players(username);

    -- ── Game saves ────────────────────────────────────────────────────────
    -- One active save slot per player (upsert on save)
    CREATE TABLE IF NOT EXISTS saves (
      id          TEXT PRIMARY KEY,               -- uuid
      player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      slot        INTEGER NOT NULL DEFAULT 1,     -- future: multiple slots
      week        INTEGER NOT NULL DEFAULT 0,
      age         INTEGER NOT NULL DEFAULT 25,
      net_worth   REAL    NOT NULL DEFAULT 1500,
      cash        REAL    NOT NULL DEFAULT 1500,
      state_json  TEXT    NOT NULL,               -- full serialised game state
      saved_at    INTEGER NOT NULL DEFAULT (unixepoch()),
      UNIQUE(player_id, slot)
    );

    CREATE INDEX IF NOT EXISTS idx_saves_player ON saves(player_id);

    -- ── Leaderboard ───────────────────────────────────────────────────────
    -- One row per player — upsert keeps only their best / most recent score
    CREATE TABLE IF NOT EXISTS leaderboard (
      player_id   TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
      username    TEXT NOT NULL,
      net_worth   REAL NOT NULL,
      cash        REAL NOT NULL,
      week        INTEGER NOT NULL,
      age         INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL DEFAULT (unixepoch())
    );

    CREATE INDEX IF NOT EXISTS idx_lb_networth ON leaderboard(net_worth DESC);

    -- ── Events log (optional analytics) ──────────────────────────────────
    -- Lightweight game-event stream — good for future features (replays, etc.)
    CREATE TABLE IF NOT EXISTS events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      player_id   TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      week        INTEGER NOT NULL,
      event_type  TEXT NOT NULL,   -- 'buy_stock', 'sell_stock', 'buy_property', etc.
      payload     TEXT,            -- JSON details
      occurred_at INTEGER NOT NULL DEFAULT (unixepoch())
    );

    CREATE INDEX IF NOT EXISTS idx_events_player ON events(player_id, occurred_at DESC);

  `);
}
