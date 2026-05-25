/**
 * Scraper orchestrator
 *
 * Runs all 4 site scrapers for every product in the database.
 * Writes results back to the products table and records a scrape log.
 * Emits SSE progress events to any connected clients.
 */
const { getDB } = require('../database');
const { sleep } = require('./utils');
const { closeBrowser } = require('./browser');
const superliquor   = require('./sites/superliquor');
const liquorland    = require('./sites/liquorland');
const thirstyliquor = require('./sites/thirstyliquor');
const bottleo       = require('./sites/bottleo');

// ── Site config ───────────────────────────────────────────────────────────────
const SITES = [
  { key: 'superliquor',   col: 'superliquor_price',   scraper: superliquor   },
  { key: 'liquorland',    col: 'liquorland_price',     scraper: liquorland    },
  { key: 'thirstyliquor', col: 'thirstyliquor_price',  scraper: thirstyliquor },
  { key: 'bottleo',       col: 'bottleo_price',        scraper: bottleo       },
];

// ── In-memory job state (single-instance) ─────────────────────────────────────
let currentJob = null; // { status, total, done, errors, startedAt, finishedAt }

function getJobState() {
  return currentJob;
}

// SSE subscribers
const subscribers = new Set();

function subscribe(res) {
  subscribers.add(res);
  return () => subscribers.delete(res);
}

function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of subscribers) {
    try { res.write(msg); } catch (_) { subscribers.delete(res); }
  }
}

// ── Per-product scrape ────────────────────────────────────────────────────────
/**
 * Scrape all 4 sites for one product, with inter-site delay.
 * Returns map: siteKey → { price, found_name, url } | null
 */
async function scrapeProduct(productName) {
  const results = {};
  for (const site of SITES) {
    try {
      results[site.key] = await site.scraper.scrape(productName);
    } catch (err) {
      results[site.key] = null;
      console.error(`  [${site.key}] Unhandled error: ${err.message}`);
    }
    // Polite delay between sites for the same product
    await sleep(600);
  }
  return results;
}

// ── Main run function ─────────────────────────────────────────────────────────
/**
 * @param {number[]|null} productIds  — if null, scrapes all products
 */
async function runScrape(productIds = null) {
  if (currentJob?.status === 'running') {
    throw new Error('A scrape is already in progress');
  }

  const db = getDB();
  const products = productIds
    ? db.prepare(
        `SELECT * FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`
      ).all(...productIds)
    : db.prepare('SELECT * FROM products').all();

  if (!products.length) {
    return { status: 'done', total: 0, done: 0, errors: 0 };
  }

  currentJob = {
    status:     'running',
    total:      products.length,
    done:       0,
    errors:     0,
    startedAt:  new Date().toISOString(),
    finishedAt: null,
  };

  broadcast('start', { ...currentJob });

  // Run in background (don't await at call-site)
  (async () => {
    const updateStmt = db.prepare(`
      UPDATE products
      SET superliquor_price   = ?,
          liquorland_price    = ?,
          thirstyliquor_price = ?,
          bottleo_price       = ?,
          last_scraped_at     = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    const logStmt = db.prepare(`
      INSERT INTO scrape_log
        (product_id, superliquor_price, liquorland_price,
         thirstyliquor_price, bottleo_price,
         superliquor_found, liquorland_found,
         thirstyliquor_found, bottleo_found)
      VALUES (?,?,?,?,?,?,?,?,?)
    `);

    for (const product of products) {
      const idx = currentJob.done + 1;
      console.log(`\n[scraper] ─── "${product.name}" (${idx}/${currentJob.total}) ───`);

      try {
        const results = await scrapeProduct(product.name);

        const sl = results.superliquor;
        const ll = results.liquorland;
        const tl = results.thirstyliquor;
        const bo = results.bottleo;

        // Summary table
        const fmt = (r) => r ? `$${r.price} ← "${r.found_name}"` : 'no match';
        console.log(`[scraper]   superliquor:    ${fmt(sl)}`);
        console.log(`[scraper]   liquorland:     ${fmt(ll)}`);
        console.log(`[scraper]   thirstyliquor:  ${fmt(tl)}`);
        console.log(`[scraper]   bottleo:        ${fmt(bo)}`);

        const found = [sl, ll, tl, bo].filter(Boolean).length;
        console.log(`[scraper]   → ${found}/4 sites matched. Writing to DB.`);

        // Only overwrite a price if we actually found one (keep existing if null result)
        updateStmt.run(
          sl ? sl.price : product.superliquor_price,
          ll ? ll.price : product.liquorland_price,
          tl ? tl.price : product.thirstyliquor_price,
          bo ? bo.price : product.bottleo_price,
          product.id,
        );

        logStmt.run(
          product.id,
          sl?.price ?? null,
          ll?.price ?? null,
          tl?.price ?? null,
          bo?.price ?? null,
          sl?.found_name ?? null,
          ll?.found_name ?? null,
          tl?.found_name ?? null,
          bo?.found_name ?? null,
        );

        currentJob.done++;
        broadcast('progress', {
          done:        currentJob.done,
          total:       currentJob.total,
          productName: product.name,
          results: {
            superliquor:   sl?.price ?? null,
            liquorland:    ll?.price ?? null,
            thirstyliquor: tl?.price ?? null,
            bottleo:       bo?.price ?? null,
          },
        });
      } catch (err) {
        currentJob.errors++;
        currentJob.done++;
        console.error(`[scraper]   ✗ Unhandled error: ${err.message}`);
        broadcast('progress', {
          done:        currentJob.done,
          total:       currentJob.total,
          productName: product.name,
          error:       err.message,
        });
      }

      // Brief pause between products (be polite to servers)
      await sleep(400);
    }

    currentJob.status     = 'done';
    currentJob.finishedAt = new Date().toISOString();
    broadcast('done', { ...currentJob });
    console.log(`\n[scraper] ═══ Done. ${currentJob.done} products in ${
      Math.round((new Date(currentJob.finishedAt) - new Date(currentJob.startedAt)) / 1000)
    }s, ${currentJob.errors} errors. ═══`);

    // Release browser resources
    await closeBrowser();
  })();

  return { started: true, total: products.length };
}

module.exports = { runScrape, getJobState, subscribe };
