/**
 * Scraper for liquorland.co.nz  (Foodstuffs NZ platform)
 *
 * Uses Puppeteer + stealth plugin.  Strategy (tried in order):
 *  1. JSON-LD structured data
 *  2. Foodstuffs / Next.js product-card DOM selectors
 *  3. Generic price/name heuristics
 */
const { newPage } = require('../browser');
const { parsePriceNZD, bestMatch, searchQuery, similarity } = require('../utils');

const SITE = 'liquorland';
const BASE = 'https://www.liquorland.co.nz';

const log  = (msg) => console.log(`  [${SITE}] ${msg}`);
const logE = (msg) => console.error(`  [${SITE}] ${msg}`);

function extractProducts() {
  const results = [];

  // ── Strategy A: JSON-LD ────────────────────────────────────────────────────
  document.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
    try {
      const data = JSON.parse(s.textContent);
      const items = Array.isArray(data) ? data : [data];
      items.forEach(item => {
        const type = item['@type'];
        if (type === 'Product') {
          const price = item.offers?.price ?? item.offers?.lowPrice;
          if (item.name && price) {
            results.push({ name: item.name, price: parseFloat(price), source: 'json-ld' });
          }
        }
        if (type === 'ItemList') {
          (item.itemListElement || []).forEach(el => {
            const p = el.item || el;
            const price = p.offers?.price;
            if (p.name && price) {
              results.push({ name: p.name, price: parseFloat(price), source: 'json-ld' });
            }
          });
        }
      });
    } catch (_) {}
  });
  if (results.length) return results;

  // ── Strategy B: Foodstuffs / Next.js product cards ─────────────────────────
  const CARD_SELS = [
    '[class*="ProductCard"]', '[class*="product-card"]',
    '[class*="ProductTile"]', '[class*="product-tile"]',
    '[data-testid*="product"]', '[data-product-id]',
    'article[class*="product"]', '[class*="product-item"]',
  ];
  const NAME_SELS = [
    '[class*="ProductName"]', '[class*="product-name"]',
    '[class*="ProductTitle"]', '[class*="product-title"]',
    '[class*="ProductHeading"]', 'h2', 'h3', 'h4',
  ];
  const PRICE_SELS = [
    '[class*="ProductPrice"]', '[class*="CurrentPrice"]',
    '[class*="product-price"]', '[class*="price__current"]',
    '[class*="SalePrice"]', '[itemprop="price"]',
    '[data-price]', '[class*="Price"]',
  ];

  for (const cardSel of CARD_SELS) {
    const cards = document.querySelectorAll(cardSel);
    if (!cards.length) continue;

    cards.forEach(card => {
      let name = null;
      for (const ns of NAME_SELS) {
        const el = card.querySelector(ns);
        if (el?.textContent.trim()) { name = el.textContent.trim(); break; }
      }
      let price = null;
      for (const ps of PRICE_SELS) {
        const el = card.querySelector(ps);
        if (!el) continue;
        const raw = el.getAttribute('data-price') ||
                    el.getAttribute('content') ||
                    el.textContent.trim();
        const n = parseFloat(raw.replace(/[^0-9.]/g, ''));
        if (!isNaN(n) && n > 0) { price = n; break; }
      }
      if (name) results.push({ name, price, source: 'product-card' });
    });

    if (results.length) break;
  }

  // ── Strategy C: __NEXT_DATA__ JSON (Next.js SSR payload) ──────────────────
  if (!results.length) {
    try {
      const nextData = window.__NEXT_DATA__;
      if (nextData) {
        // Walk the page props looking for products arrays
        const str = JSON.stringify(nextData);
        const matches = [...str.matchAll(/"name"\s*:\s*"([^"]+)"[^}]+"price"\s*:\s*([\d.]+)/g)];
        matches.slice(0, 20).forEach(m => {
          results.push({ name: m[1], price: parseFloat(m[2]), source: 'next-data' });
        });
      }
    } catch (_) {}
  }

  return results;
}

async function scrape(productName) {
  const q = searchQuery(productName);
  const url = `${BASE}/search?q=${encodeURIComponent(q)}`;
  log(`Navigating to: ${url}`);

  const page = await newPage();
  let candidates = [];

  try {
    const response = await page.goto(url, { waitUntil: 'networkidle2', timeout: 30_000 });
    log(`← HTTP ${response?.status()} (${response?.url()})`);

    await Promise.race([
      page.waitForSelector('[class*="ProductCard"], [class*="product-card"], [data-product-id]', { timeout: 8_000 }),
      page.waitForSelector('[class*="no-result"], [class*="empty"]', { timeout: 8_000 }),
    ]).catch(() => log('Selector wait timed out — attempting extraction anyway'));

    const rawTitle = await page.title();
    log(`Page title: "${rawTitle}"`);

    candidates = await page.evaluate(extractProducts);
    log(`← ${candidates.length} candidate(s) extracted (sources: ${
      [...new Set(candidates.map(c => c.source))].join(', ') || 'none'
    })`);

    if (!candidates.length) {
      const snippet = await page.evaluate(() =>
        document.body?.innerText.replace(/\s+/g, ' ').trim().slice(0, 400)
      );
      log(`Body text snippet: "${snippet}"`);
    }

  } catch (err) {
    logE(`Navigation/evaluation error: ${err.message}`);
  } finally {
    await page.close();
  }

  if (!candidates.length) {
    log('✗ No candidates found');
    return null;
  }

  const scored = candidates
    .filter(c => c.price != null)
    .map(c => ({ ...c, score: similarity(productName, c.name) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  log('Top candidates:');
  scored.forEach((c, i) =>
    log(`  ${i + 1}. "${c.name}" → $${c.price} (score: ${c.score.toFixed(2)}, via ${c.source})`));

  const match = bestMatch(productName, candidates);
  if (match) {
    log(`✓ Matched: "${match.name}" @ $${match.price}`);
    return { price: match.price, url, found_name: match.name };
  }
  log(`✗ No match above threshold (best score: ${scored[0]?.score.toFixed(2) ?? 'n/a'})`);
  return null;
}

module.exports = { scrape };
