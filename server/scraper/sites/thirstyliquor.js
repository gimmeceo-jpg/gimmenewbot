/**
 * Scraper for thirstyliquor.co.nz
 *
 * Thirsty Liquor NZ runs on a Shopify store.
 * Strategy (tried in order):
 *  1. Shopify Predictive Search JSON API
 *  2. HTML search results page
 */
const cheerio = require('cheerio');
const { fetchJSON, fetchHTML, parsePriceNZD, bestMatch, searchQuery } = require('../utils');

const BASE = 'https://www.thirstyliquor.co.nz';

// ── Strategy 1: Shopify predictive-search API ────────────────────────────────
async function tryShopifyAPI(query) {
  const url =
    `${BASE}/search/suggest.json` +
    `?q=${encodeURIComponent(query)}&type=product&limit=8`;
  const data = await fetchJSON(url);

  const products = data?.resources?.results?.products ?? [];
  return products.map(p => ({
    name:  p.title ?? '',
    // Shopify returns price as cents string, e.g. "2999" → $29.99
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
  const html = await fetchHTML(url);
  const $ = cheerio.load(html);
  const results = [];

  const CARD_SELECTORS = [
    '.product-card',
    '.product-item',
    '.grid-product',
    '.grid__item',
    '[class*="product-card"]',
    '[class*="ProductCard"]',
    'li[class*="product"]',
  ];

  const PRICE_SELECTORS = [
    '[data-product-price]',
    '[class*="price__sale"] .money',
    '[class*="price__regular"] .money',
    '.price .money',
    '.money',
    '[class*="price"] span',
    '.product-price',
  ];

  const NAME_SELECTORS = [
    '[class*="product-title"]',
    '[class*="product-name"]',
    '.card__heading a',
    'h2 a', 'h3 a', 'h2', 'h3',
    '[class*="title"]',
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
          $el.attr('data-product-price') ||
          $el.attr('content') ||
          $el.text().trim();
        price = parsePriceNZD(raw);
        if (price) break;
      }

      if (name) results.push({ name, price, url: null });
    });

    if (results.length) break;
  }

  return results;
}

// ── Main export ───────────────────────────────────────────────────────────────
async function scrape(productName) {
  const q = searchQuery(productName);
  let candidates = [];

  try { candidates = await tryShopifyAPI(q); } catch (_) {}
  if (!candidates.length) {
    try { candidates = await tryHTMLSearch(q); } catch (_) {}
  }

  const match = bestMatch(productName, candidates);
  return match ? { price: match.price, url: match.url, found_name: match.name } : null;
}

module.exports = { scrape };
