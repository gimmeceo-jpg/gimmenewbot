/**
 * Scraper for thirstyliquor.co.nz
 *
 * Thirsty Liquor NZ runs on a Shopify store.
 * Strategy (tried in order):
 *  1. Shopify Predictive Search JSON API
 *  2. HTML search results page
 */
const cheerio = require('cheerio');
const { fetchJSON, fetchHTML, parsePriceNZD, bestMatch, searchQuery, similarity } = require('../utils');

const SITE = 'thirstyliquor';
const BASE = 'https://www.thirstyliquor.co.nz';

const log  = (msg) => console.log(`  [${SITE}] ${msg}`);
const logE = (msg) => console.error(`  [${SITE}] ${msg}`);

// ── Strategy 1: Shopify predictive-search API ────────────────────────────────
async function tryShopifyAPI(query) {
  const url =
    `${BASE}/search/suggest.json` +
    `?q=${encodeURIComponent(query)}&type=product&limit=8`;
  log(`Strategy 1 – Shopify JSON API`);
  log(`  GET ${url}`);

  const data = await fetchJSON(url);
  const products = data?.resources?.results?.products ?? [];
  log(`  ← ${products.length} product(s) returned`);

  return products.map(p => ({
    name: p.title ?? '',
    // Shopify returns price as cents string e.g. "2999" → $29.99
    price: parsePriceNZD(
      typeof p.price === 'string' && /^\d+$/.test(p.price.trim())
        ? (parseInt(p.price, 10) / 100).toFixed(2)
        : p.price
    ),
    url: p.url ? `${BASE}${p.url}` : null,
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
    '.product-card', '.product-item', '.grid-product', '.grid__item',
    '[class*="product-card"]', '[class*="ProductCard"]', 'li[class*="product"]',
  ];
  const PRICE_SELECTORS = [
    '[data-product-price]',
    '[class*="price__sale"] .money', '[class*="price__regular"] .money',
    '.price .money', '.money', '[class*="price"] span', '.product-price',
  ];
  const NAME_SELECTORS = [
    '[class*="product-title"]', '[class*="product-name"]',
    '.card__heading a', 'h2 a', 'h3 a', 'h2', 'h3', '[class*="title"]',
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
        const raw = $el.attr('data-product-price') || $el.attr('content') || $el.text().trim();
        price = parsePriceNZD(raw);
        if (price) break;
      }
      if (name) results.push({ name, price, url: null });
    });

    if (results.length) break;
  }

  if (!results.length) {
    const bodyText = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 300);
    log(`  No cards matched. Body excerpt: "${bodyText}"`);
  }

  log(`  ← ${results.length} candidate(s) parsed from HTML`);
  return results;
}

// ── Main export ───────────────────────────────────────────────────────────────
async function scrape(productName) {
  const q = searchQuery(productName);
  let candidates = [];
  let strategyUsed = null;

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
