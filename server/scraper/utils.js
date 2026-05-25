/**
 * Shared scraper utilities: HTTP helpers, price parsing, name similarity.
 */
const axios = require('axios');

// ── Browser-like headers ──────────────────────────────────────────────────────
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ' +
    'AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/124.0.0.0 Safari/537.36',
  'Accept':
    'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-NZ,en;q=0.9',
  'Accept-Encoding': 'gzip, deflate, br',
  'Cache-Control': 'no-cache',
  'Connection': 'keep-alive',
  'Upgrade-Insecure-Requests': '1',
};

// ── HTTP helpers ──────────────────────────────────────────────────────────────
async function fetchHTML(url) {
  const res = await axios.get(url, {
    headers: HEADERS,
    timeout: 15_000,
    maxRedirects: 5,
    responseType: 'text',
    validateStatus: s => s < 400,
  });
  return res.data;
}

async function fetchJSON(url) {
  const res = await axios.get(url, {
    headers: { ...HEADERS, Accept: 'application/json' },
    timeout: 10_000,
    maxRedirects: 5,
    validateStatus: s => s < 400,
  });
  return res.data;
}

// ── Price parsing ─────────────────────────────────────────────────────────────
/**
 * Extract the first NZD-style price from a string.
 * Handles: "$29.99", "29.99", "$29", "NZ$29.99", "29,99" etc.
 */
function parsePriceNZD(text) {
  if (!text) return null;
  const cleaned = String(text)
    .replace(/NZ\$?/gi, '')
    .replace(/,(?=\d{2}(?:\D|$))/g, '.') // 29,99 → 29.99
    .replace(/[^\d.]/g, ' ')
    .trim();
  const match = cleaned.match(/\b(\d{1,4}(?:\.\d{1,2})?)\b/);
  if (!match) return null;
  const val = parseFloat(match[1]);
  // Sanity: $1 – $4999
  return val >= 1 && val <= 4999 ? val : null;
}

// ── Name similarity ───────────────────────────────────────────────────────────
/**
 * Jaccard token-similarity between two product-name strings.
 * Numbers (volumes, pack sizes) are treated as tokens too.
 */
function similarity(a, b) {
  const tok = s =>
    new Set(
      s.toLowerCase()
       .replace(/[^a-z0-9]/g, ' ')
       .split(/\s+/)
       .filter(t => t.length > 0)
    );
  const A = tok(a);
  const B = tok(b);
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  const union = A.size + B.size - inter;
  return union === 0 ? 0 : inter / union;
}

/**
 * Given an array of { name, price, url } candidates, return the best
 * match for `query` (Jaccard ≥ MIN_SCORE) or null.
 */
const MIN_SCORE = 0.28;

function bestMatch(query, candidates) {
  if (!candidates.length) return null;
  const scored = candidates
    .filter(c => c.price != null)
    .map(c => ({ ...c, score: similarity(query, c.name) }))
    .sort((a, b) => b.score - a.score);
  if (!scored.length || scored[0].score < MIN_SCORE) return null;
  return scored[0];
}

// ── Misc ──────────────────────────────────────────────────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Strip common noise from a product name before searching */
function searchQuery(name) {
  return name
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 80); // most search APIs cap query length
}

module.exports = {
  HEADERS,
  fetchHTML,
  fetchJSON,
  parsePriceNZD,
  similarity,   // exported so site scrapers can log per-candidate scores
  bestMatch,
  sleep,
  searchQuery,
};
