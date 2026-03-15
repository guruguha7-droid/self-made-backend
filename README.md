# Self-Made — Backend

Express + SQLite backend for the Self-Made financial simulation game.

---

## Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js 18+ |
| Framework | Express 4 |
| Database | SQLite via `better-sqlite3` |
| Auth | JWT (jsonwebtoken) + bcrypt |
| Rate limiting | express-rate-limit |

SQLite is used deliberately — it's zero-infra, fast for a single-server game, and the
`WAL` journal mode handles concurrent reads well. Swap to Postgres later by replacing
`src/db/schema.js` with a `pg` connection pool (schema is standard SQL throughout).

---

## Project structure

```
self-made-backend/
├── src/
│   ├── index.js              # Express app, route wiring, startup
│   ├── db/
│   │   └── schema.js         # DB init, table definitions, getDb()
│   ├── middleware/
│   │   ├── auth.js           # JWT requireAuth / optionalAuth / signToken
│   │   └── rateLimit.js      # Per-route rate limiters
│   ├── routes/
│   │   ├── auth.js           # /auth/*
│   │   ├── saves.js          # /saves/*
│   │   ├── leaderboard.js    # /leaderboard/*
│   │   └── events.js         # /events/*
│   └── api-client.js         # Drop-in frontend SDK (goes in the HTML game)
├── data/                     # Created automatically — holds selfmade.db
├── .env.example
└── package.json
```

---

## Quick start

```bash
# 1. Install
cd self-made-backend
npm install

# 2. Configure
cp .env.example .env
# Edit .env — at minimum set JWT_SECRET to a long random string

# 3. Run dev server (auto-restarts on file change)
npm run dev

# 4. Verify
curl http://localhost:3001/health
# → {"ok":true,"ts":1234567890}
```

---

## API reference

### Auth

| Method | Path | Auth | Body | Description |
|--------|------|------|------|-------------|
| POST | `/auth/guest` | — | — | Create anonymous player, returns JWT |
| POST | `/auth/register` | — | `{username, password, email?}` | Register, returns JWT |
| POST | `/auth/login` | — | `{username, password}` | Login, returns JWT |
| POST | `/auth/upgrade` | Bearer | `{username, password, email?}` | Upgrade guest → registered |
| GET | `/auth/me` | Bearer | — | Validate token, return player info |

### Saves

| Method | Path | Auth | Body | Description |
|--------|------|------|------|-------------|
| GET | `/saves` | Bearer | — | Load active save |
| PUT | `/saves` | Bearer | `{state: {...}}` | Upsert save (full game state) |
| DELETE | `/saves` | Bearer | — | Delete save (new game) |

### Leaderboard

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/leaderboard` | Optional | Top 100 + caller's rank if authenticated |
| PUT | `/leaderboard` | Bearer | Push score (only stored if net worth improved) |
| GET | `/leaderboard/rank` | Bearer | Just caller's rank + percentile |

### Events

| Method | Path | Auth | Body | Description |
|--------|------|------|------|-------------|
| POST | `/events` | Bearer | `{week, type, payload?}` | Log single event |
| POST | `/events/batch` | Bearer | `{events: [...]}` | Log up to 50 events at once |
| GET | `/events` | Bearer | `?limit=100&offset=0` | Get event history |

**Allowed event types:**
`buy_stock`, `sell_stock`, `buy_fund`, `sell_fund`, `buy_property`, `sell_property`,
`buy_crypto`, `sell_crypto`, `take_loan`, `repay_loan`, `start_business`, `ipo`,
`pay_expense`, `skip_expense`, `collect_income`, `bankruptcy`, `win`,
`milestone`, `regime_change`

---

## Integrating the frontend SDK

1. Open `src/api-client.js`
2. Copy the entire block into `self-made-v5.html`, **just before `let state = {`**
3. Set `API_BASE` to your backend URL:
   ```js
   const API_BASE = 'https://your-backend.fly.dev';
   ```
4. Hook into the game loop:

### In `advanceMonth()`
```js
// After checkWin(); render();
apiSaveGame(state);                                            // save state
apiPushScore(state.netWorth, state.cash, state.week, state.age); // update leaderboard
```

### Replace `lbSubmitScore()`
The existing `lbSubmitScore()` / `lbPushScore()` / `lbLoad()` functions that use
`window.storage` can be removed. Replace with:
```js
async function lbSubmitScore() {
  const lb = await apiGetLeaderboard();
  if (lb) {
    lbData = { entries: lb.entries, lastUpdated: Date.now() };
  }
  await apiPushScore(state.netWorth, state.cash, state.week, state.age);
  if (lbOpen) render();
}
```

### On game start / page load
```js
// After dismissChapter() sets _gameStarted = true:
const saved = await apiLoadSave();
if (saved && saved.state) {
  // Restore state
  Object.assign(state, saved.state);
  render();
}
```

### Log key events
```js
// In buyStock():
apiLogEvent('buy_stock', state.week, { ticker, shares, price });

// In sellStock():
apiLogEvent('sell_stock', state.week, { ticker, shares, price, profit });

// In checkWin():
apiLogEvent('win', state.week, { netWorth: state.netWorth });
```

---

## Deployment

### Fly.io (recommended — free tier, persistent volume for SQLite)

```bash
# Install flyctl, then:
fly launch --name self-made-backend
fly volumes create data --size 1    # persistent SQLite volume
fly secrets set JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(64).toString('hex'))")
fly secrets set CORS_ORIGIN=https://your-game-url.com
fly deploy
```

Add to `fly.toml`:
```toml
[mounts]
  source = "data"
  destination = "/app/data"

[env]
  DB_PATH = "/app/data/selfmade.db"
  PORT = "8080"
```

### Railway / Render
Set the same env vars (`JWT_SECRET`, `CORS_ORIGIN`, `DB_PATH`) in the dashboard.
Note: both platforms reset the filesystem on deploy — use a persistent disk add-on
or migrate to Postgres (`pg` driver, same SQL schema) for durability.

### Environment variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `PORT` | No | `3001` | Listen port |
| `JWT_SECRET` | **Yes** | `change-me-in-production` | JWT signing secret — must be changed |
| `DB_PATH` | No | `./data/selfmade.db` | Path to SQLite file |
| `CORS_ORIGIN` | No | `*` | Allowed CORS origin (tighten in prod) |

---

## Database

Tables are created automatically on first startup. To inspect:

```bash
sqlite3 data/selfmade.db
.tables
SELECT count(*) FROM leaderboard;
SELECT username, net_worth, week FROM leaderboard ORDER BY net_worth DESC LIMIT 10;
```

To back up:
```bash
sqlite3 data/selfmade.db ".backup data/selfmade.backup.db"
```
