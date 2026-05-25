/**
 * Scraper for thirstyliquor.co.nz  (Shopify platform)
 *
 * Uses Puppeteer + stealth plugin.  Strategy (tried in order):
 *  1. JSON-LD structured data
 *  2. Shopify product-card DOM selectors
 *  3. Shopify window.Shopify / __st global data
 */
const { newPage } = require('../browser');
const { bestMatch, searchQuery, similarity } = require('../utils');

const SITE = 'thirstyliquor';
const BASE = 'https://www.thirstyliquor.co.nz';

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
        if (item['@type'] === 'Product') {
          const price = item.offers?.price ?? item.offers?.lowPrice;
          if (item.name && price) {
            results.push({ name: item.name, price: parseFloat(price), source: 'json-ld' });
          }
        }
      });
    } catch (_) {}
  });
  if (results.length) return results;

  // ── Strategy B: Shopify product cards ──────────────────────────────────────
  const CARD_SELS = [
    '.product-card', '.product-item', '.grid-product',
    '[class*="product-card"]', '[class*="ProductCard"]',
    'li.grid__item', '[class*="product-item"]',
  ];
  const NAME_SELS = [
    '[class*="product-title"]', '[class*="product-name"]',
    '.card__heading', 'h2', 'h3', '[class*="title"]',
  ];
  const PRICE_SELS = [
    '[data-product-price]', '[class*="price__sale"] .money',
    '[class*="price__regular"] .money', '.price .money',
    '.money', '[class*="price"]',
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
        const raw = el.getAttribute('data-product-price') || el.textContent.trim();
        // Shopify stores prices in cents as a data attribute
        const cents = el.getAttribute('data-product-price');
        if (cents && /^\d+$/.test(cents.trim())) {
          price = parseInt(cents, 10) / 100;
          break;
        }
        const n = parseFloat(raw.replace(/[^0-9.]/g, ''));
        if (!isNaN(n) && n > 0) { price = n; break; }
      }
      if (name) results.push({ name, price, source: 'product-card' });
    });

    if (results.length) break;
  }

  // ── Strategy C: Shopify meta tags ──────────────────────────────────────────
  if (!results.length) {
    const metaPrice = document.querySelector('meta[property="og:price:amount"]');
    const metaTitle = document.querySelector('meta[property="og:title"]');
    if (metaPrice && metaTitle) {
      results.push({
        name: metaTitle.content,
        price: parseFloat(metaPrice.content),
        source: 'og-meta',
      });
    }
  }

  return results;
}

async function scrape(productName) {
  const q = searchQuery(productName);
  const url = `${BASE}/search?type=product&q=${encodeURIComponent(q)}`;
  log(`Navigating to: ${url}`);

  const page = await newPage();
  let candidates = [];

  try {
    const response = await page.goto(url, { waitUntil: 'networkidle2', timeout: 30_000 });
    log(`← HTTP ${response?.status()} (${response?.url()})`);

    await Promise.race([
      page.waitForSelector('.product-card, .grid-product, .money, [class*="product"]', { timeout: 8_000 }),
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
