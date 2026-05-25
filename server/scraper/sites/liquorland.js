/**
 * Scraper for liquorland.co.nz
 *
 * Liquorland NZ (Foodstuffs) uses a custom platform.
 * Strategy (tried in order):
 *  1. JSON search API  (platform may expose /api/search or similar)
 *  2. HTML search results page
 */
const cheerio = require('cheerio');
const { fetchJSON, fetchHTML, parsePriceNZD, bestMatch, searchQuery } = require('../utils');

const BASE = 'https://www.liquorland.co.nz';

// ── Strategy 1: Try known JSON / XHR search endpoints ─────────────────────────
async function tryJSONSearch(query) {
  const endpoints = [
    `${BASE}/api/2.0/page/search?q=${encodeURIComponent(query)}&inStockOnly=false&pg=1&ps=12`,
    `${BASE}/search/suggest.json?q=${encodeURIComponent(query)}&type=product&limit=8`,
  ];

  for (const url of endpoints) {
    try {
      const data = await fetchJSON(url);

      // Foodstuffs-style response
      const products =
        data?.products ??
        data?.results ??
        data?.items ??
        data?.resources?.results?.products ??
        [];

      if (Array.isArray(products) && products.length) {
        return products.map(p => ({
          name:  p.name ?? p.title ?? p.productName ?? '',
          price: parsePriceNZD(
            p.price ?? p.currentPrice ?? p.salePrice ?? p.pricePerUnit ?? ''
          ),
          url: p.url ? `${BASE}${p.url}` : (p.href ?? null),
        }));
      }
    } catch (_) { /* try next */ }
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
    try {
      const html = await fetchHTML(url);
      const $ = cheerio.load(html);
      const results = [];

      // Foodstuffs / custom platform product card patterns
      const CARD_SELECTORS = [
        '[class*="ProductCard"]',
        '[class*="product-card"]',
        '[class*="product-tile"]',
        '[class*="ProductTile"]',
        '[class*="product-item"]',
        '.product',
        'article[class*="product"]',
        '[data-product-id]',
        '[data-testid*="product"]',
      ];

      const PRICE_SELECTORS = [
        '[class*="ProductPrice"]',
        '[class*="product-price"]',
        '[class*="price__current"]',
        '[class*="CurrentPrice"]',
        '[class*="sale-price"]',
        '[class*="Price"] span',
        '.price',
        '[itemprop="price"]',
        '[data-price]',
      ];

      const NAME_SELECTORS = [
        '[class*="ProductName"]',
        '[class*="product-name"]',
        '[class*="ProductTitle"]',
        '[class*="product-title"]',
        'h1', 'h2', 'h3', 'h4',
        '[class*="title"]',
        '[class*="name"]',
      ];

      for (const cardSel of CARD_SELECTORS) {
        const cards = $(cardSel);
        if (!cards.length) continue;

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

      if (results.length) return results;
    } catch (_) { /* try next url */ }
  }
  return [];
}

// ── Main export ───────────────────────────────────────────────────────────────
async function scrape(productName) {
  const q = searchQuery(productName);
  let candidates = await tryJSONSearch(q);
  if (!candidates.length) candidates = await tryHTMLSearch(q);

  const match = bestMatch(productName, candidates);
  return match ? { price: match.price, url: match.url, found_name: match.name } : null;
}

module.exports = { scrape };
