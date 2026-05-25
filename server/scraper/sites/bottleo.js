/**
 * Scraper for thebottleo.co.nz
 *
 * The Bottle-O NZ (Foodstuffs) – shares platform patterns with Liquorland.
 * Strategy (tried in order):
 *  1. JSON search/suggest API
 *  2. HTML search results page
 */
const cheerio = require('cheerio');
const { fetchJSON, fetchHTML, parsePriceNZD, bestMatch, searchQuery } = require('../utils');

const BASE = 'https://www.thebottleo.co.nz';

// ── Strategy 1: JSON API ──────────────────────────────────────────────────────
async function tryJSONSearch(query) {
  const endpoints = [
    `${BASE}/api/2.0/page/search?q=${encodeURIComponent(query)}&inStockOnly=false&pg=1&ps=12`,
    `${BASE}/search/suggest.json?q=${encodeURIComponent(query)}&type=product&limit=8`,
    `${BASE}/api/search?q=${encodeURIComponent(query)}&limit=12`,
  ];

  for (const url of endpoints) {
    try {
      const data = await fetchJSON(url);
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
    } catch (_) {}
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

      const CARD_SELECTORS = [
        '[class*="ProductCard"]',
        '[class*="product-card"]',
        '[class*="product-tile"]',
        '[class*="ProductTile"]',
        '[class*="product-item"]',
        '[data-product-id]',
        '[data-testid*="product"]',
        'article',
        '.product',
      ];

      const PRICE_SELECTORS = [
        '[class*="ProductPrice"]',
        '[class*="product-price"]',
        '[class*="CurrentPrice"]',
        '[class*="price__sale"]',
        '[class*="price__current"]',
        '[itemprop="price"]',
        '[data-price]',
        '.price',
        '[class*="Price"] span',
      ];

      const NAME_SELECTORS = [
        '[class*="ProductName"]',
        '[class*="product-name"]',
        '[class*="ProductTitle"]',
        '[class*="product-title"]',
        'h1', 'h2', 'h3', 'h4',
        '[class*="heading"]',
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
            const raw =
              $el.attr('data-price') ||
              $el.attr('content') ||
              $el.text().trim();
            price = parsePriceNZD(raw);
            if (price) break;
          }
          if (name) results.push({ name, price, url: null });
        });

        if (results.length) break;
      }

      if (results.length) return results;
    } catch (_) {}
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
