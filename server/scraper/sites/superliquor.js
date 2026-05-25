/**
 * Scraper for superliquor.co.nz
 *
 * Strategy (tried in order):
 *  1. Shopify Predictive Search JSON API  → fastest, no HTML parsing
 *  2. HTML search results page            → fallback
 */
const cheerio = require('cheerio');
const { fetchJSON, fetchHTML, parsePriceNZD, bestMatch, searchQuery, similarity } = require('../utils');

const SITE = 'superliquor';
const BASE = 'https://www.superliquor.co.nz';

const log  = (msg) => console.log(`  [${SITE}] ${msg}`);
const logE = (msg) => console.error(`  [${SITE}] ${msg}`);

// ── Strategy 1: Shopify predictive-search JSON API ────────────────────────────
async function tryShopifyAPI(query) {
  const url =
    `${BASE}/search/suggest.json` +
    `?q=${encodeURIComponent(query)}&type=product&limit=8`;
  log(`Strategy 1 – Shopify JSON API`);
  log(`  GET ${url}`);

  const data = await fetchJSON(url);
  const resources = data?.resources?.results?.products ?? [];
  log(`  ← ${resources.length} product(s) returned`);

  return resources.map(p => ({
    name:  p.title,
    price: parsePriceNZD(p.price),
    url:   p.url ? `${BASE}${p.url}` : null,
  }));
}

// ── Strategy 2: HTML search page ──────────────────────────────────────────────
async function tryHTMLSearch(query) {
  const url = `${BASE}/search?type=product&q=${encodeURIComponent(query)}`;
  log(`Strategy 2 – HTML search page`);
  log(`  GET ${url}`);

  const html = await fetchHTML(url);
  log(`  ← ${html.length} bytes received`);
  const $ = cheerio.load(html);
  const results = [];

  const CARD_SELECTORS = [
    '.product-card', '.product-item', '.grid-product',
    '[class*="product-item"]', '[class*="ProductItem"]', 'li.grid__item',
  ];
  const PRICE_SELECTORS = [
    '[class*="price"] .money', '[data-product-price]',
    '[class*="price__regular"]', '[class*="price__sale"]',
    '[class*="product-price"]', '.price .money', '.money', '[class*="Price"]',
  ];
  const NAME_SELECTORS = [
    '[class*="product-title"]', '[class*="product-name"]',
    '[class*="ProductTitle"]', 'h2', 'h3', 'h4',
    '.card__heading', '[class*="card-title"]',
  ];

  for (const cardSel of CARD_SELECTORS) {
    const cards = $(cardSel);
    if (cards.length === 0) continue;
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
        const t = $card.find(ps).first().text().trim() ||
                  $card.find(ps).first().attr('data-product-price') || '';
        price = parsePriceNZD(t);
        if (price) break;
      }
      const href = $card.find('a[href*="/products/"]').first().attr('href');
      if (name) results.push({ name, price, url: href ? `${BASE}${href}` : null });
    });

    if (results.length) break;
  }

  if (!results.length) {
    log(`  No cards matched; trying last-resort .product selector`);
    $('[class*="product"], .product').each((_, el) => {
      const $el = $(el);
      const name = $el.text().replace(/\s+/g, ' ').trim().slice(0, 100);
      const price = parsePriceNZD($el.find('.money, [class*="price"]').first().text());
      if (price) results.push({ name, price, url: null });
    });
  }

  log(`  ← ${results.length} candidate(s) parsed from HTML`);
  return results;
}

// ── Main export ───────────────────────────────────────────────────────────────
async function scrape(productName) {
  const q = searchQuery(productName);
  let candidates = [];
  let strategyUsed = 'none';

  try {
    candidates = await tryShopifyAPI(q);
    if (candidates.length) strategyUsed = 'Shopify JSON API';
  } catch (err) {
    logE(`Strategy 1 failed: ${err.code ?? err.message}${err.response ? ` (HTTP ${err.response.status})` : ''}`);
  }

  if (!candidates.length) {
    try {
      candidates = await tryHTMLSearch(q);
      if (candidates.length) strategyUsed = 'HTML search';
    } catch (err) {
      logE(`Strategy 2 failed: ${err.code ?? err.message}${err.response ? ` (HTTP ${err.response.status})` : ''}`);
    }
  }

  if (!candidates.length) {
    log(`✗ No candidates from any strategy`);
    return null;
  }

  // Log top candidates with similarity scores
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
