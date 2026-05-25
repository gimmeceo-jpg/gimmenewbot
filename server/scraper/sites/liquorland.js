/**
 * Scraper for liquorland.co.nz
 *
 * Liquorland NZ (Foodstuffs) uses a custom platform.
 * Strategy (tried in order):
 *  1. JSON search API  (platform may expose /api/search or similar)
 *  2. HTML search results page
 */
const cheerio = require('cheerio');
const { fetchJSON, fetchHTML, parsePriceNZD, bestMatch, searchQuery, similarity } = require('../utils');

const SITE = 'liquorland';
const BASE = 'https://www.liquorland.co.nz';

const log  = (msg) => console.log(`  [${SITE}] ${msg}`);
const logE = (msg) => console.error(`  [${SITE}] ${msg}`);

// ── Strategy 1: Try known JSON / XHR search endpoints ─────────────────────────
async function tryJSONSearch(query) {
  const endpoints = [
    `${BASE}/api/2.0/page/search?q=${encodeURIComponent(query)}&inStockOnly=false&pg=1&ps=12`,
    `${BASE}/search/suggest.json?q=${encodeURIComponent(query)}&type=product&limit=8`,
  ];

  for (const url of endpoints) {
    log(`Strategy 1 – JSON API`);
    log(`  GET ${url}`);
    try {
      const data = await fetchJSON(url);
      const products =
        data?.products ?? data?.results ?? data?.items ??
        data?.resources?.results?.products ?? [];

      if (Array.isArray(products) && products.length) {
        log(`  ← ${products.length} product(s) from JSON`);
        return products.map(p => ({
          name:  p.name ?? p.title ?? p.productName ?? '',
          price: parsePriceNZD(p.price ?? p.currentPrice ?? p.salePrice ?? p.pricePerUnit ?? ''),
          url:   p.url ? `${BASE}${p.url}` : (p.href ?? null),
        }));
      }
      log(`  ← Responded but no products array (keys: ${Object.keys(data ?? {}).join(', ')})`);
    } catch (err) {
      logE(`  ${url} → ${err.code ?? err.message}${err.response ? ` (HTTP ${err.response.status})` : ''}`);
    }
  }
  return [];
}

// ── Strategy 2: HTML search page ──────────────────────────────────────────────
async function tryHTMLSearch(query) {
  const urls = [
    `${BASE}/search?q=${encodeURIComponent(query)}`,
    `${BASE}/search?query=${encodeURIComponent(query)}`,
  ];

  for (const url of urls) {
    log(`Strategy 2 – HTML search`);
    log(`  GET ${url}`);
    try {
      const html = await fetchHTML(url);
      log(`  ← ${html.length} bytes received`);
      const $ = cheerio.load(html);
      const results = [];

      const CARD_SELECTORS = [
        '[class*="ProductCard"]', '[class*="product-card"]',
        '[class*="product-tile"]', '[class*="ProductTile"]',
        '[class*="product-item"]', '.product',
        'article[class*="product"]', '[data-product-id]', '[data-testid*="product"]',
      ];
      const PRICE_SELECTORS = [
        '[class*="ProductPrice"]', '[class*="product-price"]',
        '[class*="price__current"]', '[class*="CurrentPrice"]',
        '[class*="sale-price"]', '[class*="Price"] span',
        '.price', '[itemprop="price"]', '[data-price]',
      ];
      const NAME_SELECTORS = [
        '[class*="ProductName"]', '[class*="product-name"]',
        '[class*="ProductTitle"]', '[class*="product-title"]',
        'h1', 'h2', 'h3', 'h4', '[class*="title"]', '[class*="name"]',
      ];

      for (const cardSel of CARD_SELECTORS) {
        const cards = $(cardSel);
        if (!cards.length) continue;
        log(`  Card selector matched: "${cardSel}" (${cards.length} cards)`);

        cards.each((_, card) => {
          const $card = $(card);
          let name = null;
          for (const ns of NAME_SELECTORS) {
            const t = $card.find(ns).first().text().trim();
            if (t) { name = t; break; }
          }
          let price = null;
          for (const ps of PRICE_SELECTORS) {
            const $el = $card.find(ps).first();
            const t = $el.text().trim() || $el.attr('data-price') || $el.attr('content') || '';
            price = parsePriceNZD(t);
            if (price) break;
          }
          if (name) results.push({ name, price, url: null });
        });

        if (results.length) break;
      }

      if (!results.length) {
        // Log a small HTML excerpt to help diagnose selector misses
        const bodyText = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 300);
        log(`  No cards matched. Body excerpt: "${bodyText}"`);
      }

      log(`  ← ${results.length} candidate(s) parsed from HTML`);
      if (results.length) return results;
    } catch (err) {
      logE(`  ${url} → ${err.code ?? err.message}${err.response ? ` (HTTP ${err.response.status})` : ''}`);
    }
  }
  return [];
}

// ── Main export ───────────────────────────────────────────────────────────────
async function scrape(productName) {
  const q = searchQuery(productName);
  let candidates = await tryJSONSearch(q);
  let strategyUsed = candidates.length ? 'JSON API' : null;

  if (!candidates.length) {
    candidates = await tryHTMLSearch(q);
    if (candidates.length) strategyUsed = 'HTML search';
  }

  if (!candidates.length) {
    log(`✗ No candidates from any strategy`);
    return null;
  }

  const scored = candidates
    .map(c => ({ ...c, score: similarity(productName, c.name) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  log(`Top candidates via ${strategyUsed}:`);
  scored.forEach((c, i) =>
    log(`  ${i + 1}. "${c.name}" → ${c.price != null ? `$${c.price}` : 'no price'} (score: ${c.score.toFixed(2)})`));

  const match = bestMatch(productName, candidates);
  if (match) {
    log(`✓ Matched: "${match.name}" @ $${match.price}`);
    return { price: match.price, url: match.url, found_name: match.name };
  } else {
    log(`✗ No match above threshold (best score: ${scored[0]?.score.toFixed(2) ?? 'n/a'})`);
    return null;
  }
}

module.exports = { scrape };
