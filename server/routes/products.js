const express = require('express');
const multer = require('multer');
const { parse } = require('csv-parse/sync');
const { getDB } = require('../database');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// ── helpers ──────────────────────────────────────────────────────────────────

function currentWeek() {
  const now = new Date();
  const jan1 = new Date(now.getFullYear(), 0, 1);
  const week = Math.ceil(((now - jan1) / 86400000 + jan1.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

function previousWeek() {
  const now = new Date();
  now.setDate(now.getDate() - 7);
  const jan1 = new Date(now.getFullYear(), 0, 1);
  const week = Math.ceil(((now - jan1) / 86400000 + jan1.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(week).padStart(2, '0')}`;
}

const STORES = ['superliquor', 'liquorland', 'thirstyliquor', 'bottleo', 'gimme'];
const PRICE_COLS = STORES.map(s => `${s}_price`);

// ── GET /api/products ─────────────────────────────────────────────────────────
router.get('/', (req, res) => {
  try {
    const db = getDB();
    const prevWeek = previousWeek();

    const products = db.prepare(`SELECT * FROM products ORDER BY name COLLATE NOCASE`).all();

    // Fetch last-week snapshot for each product in one query
    const histRows = db.prepare(`
      SELECT h.*
      FROM price_history h
      INNER JOIN (
        SELECT product_id, MAX(snapshot_week) AS max_week
        FROM price_history
        WHERE snapshot_week <= ?
        GROUP BY product_id
      ) latest ON h.product_id = latest.product_id AND h.snapshot_week = latest.max_week
    `).all(prevWeek);

    const histMap = {};
    for (const row of histRows) {
      histMap[row.product_id] = row;
    }

    const result = products.map(p => {
      const hist = histMap[p.id] || null;
      return {
        ...p,
        last_superliquor_price:   hist ? hist.superliquor_price   : null,
        last_liquorland_price:    hist ? hist.liquorland_price     : null,
        last_thirstyliquor_price: hist ? hist.thirstyliquor_price : null,
        last_bottleo_price:       hist ? hist.bottleo_price        : null,
        last_gimme_price:         hist ? hist.gimme_price          : null,
        snapshot_week:            hist ? hist.snapshot_week        : null,
      };
    });

    res.json(result);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/products ────────────────────────────────────────────────────────
router.post('/', (req, res) => {
  try {
    const db = getDB();
    const { name, superliquor_price, liquorland_price, thirstyliquor_price, bottleo_price, gimme_price } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ error: 'Product name is required' });
    }

    const stmt = db.prepare(`
      INSERT INTO products (name, superliquor_price, liquorland_price, thirstyliquor_price, bottleo_price, gimme_price)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    const info = stmt.run(
      name.trim(),
      superliquor_price   !== '' && superliquor_price   != null ? Number(superliquor_price)   : null,
      liquorland_price    !== '' && liquorland_price    != null ? Number(liquorland_price)    : null,
      thirstyliquor_price !== '' && thirstyliquor_price != null ? Number(thirstyliquor_price) : null,
      bottleo_price       !== '' && bottleo_price       != null ? Number(bottleo_price)       : null,
      gimme_price         !== '' && gimme_price         != null ? Number(gimme_price)         : null,
    );

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(product);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'A product with that name already exists' });
    }
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /api/products/:id ─────────────────────────────────────────────────────
router.put('/:id', (req, res) => {
  try {
    const db = getDB();
    const { id } = req.params;
    const { name, superliquor_price, liquorland_price, thirstyliquor_price, bottleo_price, gimme_price } = req.body;

    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Product not found' });

    const toNum = v => (v !== '' && v != null ? Number(v) : null);

    db.prepare(`
      UPDATE products
      SET name = ?, superliquor_price = ?, liquorland_price = ?,
          thirstyliquor_price = ?, bottleo_price = ?, gimme_price = ?
      WHERE id = ?
    `).run(
      name ? name.trim() : existing.name,
      toNum(superliquor_price),
      toNum(liquorland_price),
      toNum(thirstyliquor_price),
      toNum(bottleo_price),
      toNum(gimme_price),
      id
    );

    const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    res.json(updated);
  } catch (err) {
    if (err.message.includes('UNIQUE')) {
      return res.status(409).json({ error: 'A product with that name already exists' });
    }
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /api/products/:id ──────────────────────────────────────────────────
router.delete('/:id', (req, res) => {
  try {
    const db = getDB();
    const { id } = req.params;
    const info = db.prepare('DELETE FROM products WHERE id = ?').run(id);
    if (info.changes === 0) return res.status(404).json({ error: 'Product not found' });
    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── DELETE /api/products/bulk ─────────────────────────────────────────────────
router.delete('/bulk', (req, res) => {
  try {
    const db = getDB();
    const { ids } = req.body;
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids array is required' });
    }
    const placeholders = ids.map(() => '?').join(',');
    const info = db.prepare(`DELETE FROM products WHERE id IN (${placeholders})`).run(...ids);
    res.json({ deleted: info.changes });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/products/bulk (CSV upload) ──────────────────────────────────────
router.post('/bulk', upload.single('file'), (req, res) => {
  try {
    const db = getDB();

    if (!req.file) {
      return res.status(400).json({ error: 'No CSV file uploaded' });
    }

    const csvText = req.file.buffer.toString('utf-8');
    const records = parse(csvText, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });

    const REQUIRED_COL = 'product_name';
    if (records.length > 0 && !Object.keys(records[0]).includes(REQUIRED_COL)) {
      return res.status(400).json({
        error: `CSV must have a "${REQUIRED_COL}" column. ` +
               `Found columns: ${Object.keys(records[0]).join(', ')}`
      });
    }

    const toNum = v => (v !== '' && v != null ? Number(v) : null);

    const insert = db.prepare(`
      INSERT INTO products (name, superliquor_price, liquorland_price, thirstyliquor_price, bottleo_price, gimme_price)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET
        superliquor_price   = excluded.superliquor_price,
        liquorland_price    = excluded.liquorland_price,
        thirstyliquor_price = excluded.thirstyliquor_price,
        bottleo_price       = excluded.bottleo_price,
        gimme_price         = excluded.gimme_price,
        updated_at          = CURRENT_TIMESTAMP
    `);

    const insertMany = db.transaction((rows) => {
      let inserted = 0, updated = 0;
      for (const row of rows) {
        const name = (row.product_name || '').trim();
        if (!name) continue;
        const info = insert.run(
          name,
          toNum(row.superliquor_price),
          toNum(row.liquorland_price),
          toNum(row.thirstyliquor_price),
          toNum(row.bottleo_price),
          toNum(row.gimme_price),
        );
        if (info.changes > 0) {
          // SQLite lastInsertRowid == 0 on update conflict path, use changes instead
          inserted++;
        }
      }
      return { processed: rows.length, inserted };
    });

    const result = insertMany(records);
    res.json({ success: true, ...result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/products/snapshot (weekly snapshot) ────────────────────────────
router.post('/snapshot', (req, res) => {
  try {
    const db = getDB();
    const week = currentWeek();

    const products = db.prepare('SELECT * FROM products').all();

    const upsert = db.prepare(`
      INSERT INTO price_history
        (product_id, superliquor_price, liquorland_price, thirstyliquor_price, bottleo_price, gimme_price, snapshot_week)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING
    `);

    // Create unique constraint if not exists (handled by index below)
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_history_unique
        ON price_history(product_id, snapshot_week);
    `);

    const snap = db.transaction((prods) => {
      let count = 0;
      for (const p of prods) {
        const info = upsert.run(
          p.id,
          p.superliquor_price,
          p.liquorland_price,
          p.thirstyliquor_price,
          p.bottleo_price,
          p.gimme_price,
          week
        );
        if (info.changes > 0) count++;
      }
      return count;
    });

    const saved = snap(products);
    res.json({ success: true, week, snapshots_saved: saved, total_products: products.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// ── GET /api/products/history/:id ────────────────────────────────────────────
router.get('/history/:id', (req, res) => {
  try {
    const db = getDB();
    const rows = db.prepare(`
      SELECT * FROM price_history
      WHERE product_id = ?
      ORDER BY snapshot_week DESC
      LIMIT 52
    `).all(req.params.id);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
