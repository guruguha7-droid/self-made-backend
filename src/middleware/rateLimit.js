// src/middleware/rateLimit.js
// Per-route rate limiters using express-rate-limit

import rateLimit from 'express-rate-limit';

// Auth endpoints — strict (prevents brute force)
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,  // 15 minutes
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later' },
});

// Save endpoints — generous (called every week tick ~every few seconds)
export const saveLimiter = rateLimit({
  windowMs: 60 * 1000,       // 1 minute
  max: 60,                    // 1 save/sec sustained
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Saving too frequently' },
});

// Leaderboard reads — moderate
export const lbReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many leaderboard requests' },
});

// General API — broad fallback
export const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded' },
});
