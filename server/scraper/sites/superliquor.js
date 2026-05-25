/**
 * Scraper for superliquor.co.nz
 *
 * Strategy (tried in order):
 *  1. Shopify Predictive Search JSON API  → fastest, no HTML parsing
 *  2. HTML search results page            → fallback
 */
const cheerio = require('cheerio');
const { fetchJSON, fetchHTML, parsePriceNZD, bestMatch, searchQuery } = require('../utils');

const BASE = 'https://www.superliquor.co.nz';

// ── Strategy 1: Shopify predictive-search JSON API ────────────────────────────
async function tryShopifyAPI(query) {
  const url =
    `${BASE}/search/suggest.json` +
    `?q=${encodeURIComponent(query)}&type=product&limit=8`;
  const data = await fetchJSON(url);

  const resources = data?.resources?.results?.products ?? [];
  return resources.map(p => ({
    name:  p.title,
    price: parsePriceNZD(p.price),
    url:   p.url ? `${BASE}${p.url}` : null,
  }));
}

// ── Strategy 2: HTML search page ──────────────────────────────────────────────
async function tryHTMLSearch(query) {
  const url = `${BASE}/search?type=product&q=${encodeURIComponent(query)}`;
  const html = await fetchHTML(url);
  const $ = cheerio.load(html);
  const results = [];

  // Common Shopify theme product-card selectors
  const CARD_SELECTORS = [
    '.product-card',
    '.product-item',
    '.grid-product',
    '[class*="product-item"]',
    '[class*="ProductItem"]',
    'li.grid__item',
  ];

  const PRICE_SELECTORS = [
    '[class*="price"] .money',
    '[data-product-price]',
    '[class*="price__regular"]',
    '[class*="price__sale"]',
    '[class*="product-price"]',
    '.price .money',
    '.money',
    '[class*="Price"]',
  ];

  const NAME_SELECTORS = [
    '[class*="product-title"]',
    '[class*="product-name"]',
    '[class*="ProductTitle"]',
    'h2', 'h3', 'h4',
    '.card__heading',
    '[class*="card-title"]',
  ];

  // Try each card selector until we find cards
  for (const cardSel of CARD_SELECTORS) {
    const cards = $(cardSel);
    if (cards.length === 0) continue;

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
      if (name) {
        results.push({ name, price, url: href ? `${BASE}${href}` : null });
      }
    });

    if (results.length) break;
  }

  // Last resort: extract all .money prices alongside nearby text
  if (!results.length) {
    $('[class*="product"], .product').each((_, el) => {
      const $el = $(el);
      const name = $el.text().replace(/\s+/g, ' ').trim().slice(0, 100);
      const priceText = $el.find('.money, [class*="price"]').first().text();
      const price = parsePriceNZD(priceText);
      if (price) results.push({ name, price, url: null });
    });
  }

  return results;
}

// ── Main export ───────────────────────────────────────────────────────────────
async function scrape(productName) {
  const q = searchQuery(productName);
  let candidates = [];

  try {
    candidates = await tryShopifyAPI(q);
  } catch (_) { /* not Shopify or blocked */ }

  if (!candidates.length) {
    try {
      candidates = await tryHTMLSearch(q);
    } catch (_) { /* site blocked / timeout */ }
  }

  const match = bestMatch(productName, candidates);
  return match ? { price: match.price, url: match.url, found_name: match.name } : null;
}

module.exports = { scrape };
