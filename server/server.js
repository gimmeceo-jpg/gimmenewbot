// force redeploy
const express = require('express');
const cors = require('cors');
const path = require('path');
const { initDB } = require('./database');
const productsRouter = require('./routes/products');
const scrapeRouter   = require('./routes/scrape');
const { startScheduler } = require('./scraper/scheduler');

const app = express();
const PORT = process.env.PORT || 3001;

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ── API Routes ────────────────────────────────────────────────────────────────
app.use('/api/products', productsRouter);
app.use('/api/scrape',   scrapeRouter);

// Health check
app.get('/api/health', (_req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

// ── Serve React build in production ──────────────────────────────────────────
const CLIENT_BUILD = path.join(__dirname, '../client/dist');
app.use(express.static(CLIENT_BUILD));
app.get('*', (_req, res) => {
  const indexPath = path.join(CLIENT_BUILD, 'index.html');
  const fs = require('fs');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.json({ message: 'API is running. Build the client with: cd client && npm run build' });
  }
});

// ── Start ─────────────────────────────────────────────────────────────────────
initDB();
startScheduler();
app.listen(PORT, '0.0.0.0', () => {
  console.log(`🍺 GIMME Price Tracker running on http://localhost:${PORT}`);
});
