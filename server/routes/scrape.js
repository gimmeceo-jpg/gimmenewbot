/**
 * Scrape API routes
 *
 *  POST /api/scrape          — start a full scrape (or pass { ids: [...] } for subset)
 *  GET  /api/scrape/status   — current job state
 *  GET  /api/scrape/stream   — SSE stream of live progress events
 */
const express = require('express');
const { runScrape, getJobState, subscribe } = require('../scraper/index');

const router = express.Router();

// ── POST /api/scrape ──────────────────────────────────────────────────────────
router.post('/', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : null;
    const result = await runScrape(ids);
    res.json(result);
  } catch (err) {
    // Already running
    if (err.message.includes('already in progress')) {
      return res.status(409).json({ error: err.message });
    }
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/scrape/status ────────────────────────────────────────────────────
router.get('/status', (req, res) => {
  const job = getJobState();
  res.json(job ?? { status: 'idle' });
});

// ── GET /api/scrape/stream — SSE ──────────────────────────────────────────────
router.get('/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Send current state immediately so the client has context
  const current = getJobState();
  if (current) {
    res.write(`event: status\ndata: ${JSON.stringify(current)}\n\n`);
  }

  // Keepalive ping every 25 s
  const ping = setInterval(() => {
    try { res.write(': keepalive\n\n'); } catch (_) {}
  }, 25_000);

  const unsubscribe = subscribe(res);

  req.on('close', () => {
    clearInterval(ping);
    unsubscribe();
  });
});

module.exports = router;
