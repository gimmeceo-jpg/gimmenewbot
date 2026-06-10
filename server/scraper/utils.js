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
 * Abbreviation / synonym expansion table.  Each key is a single normalized
 * token; the value is the canonical token(s) it expands to.  This lets short,
 * abbreviated product names on GIMME match the fuller names competitor sites
 * use, e.g. "Fat Bird Sauv Blanc" → "Fat Bird Sauvignon Blanc",
 * "JW Black Label 1L" → "Johnnie Walker Black Label 1L".
 */
const ABBREVIATIONS = {
  // varietals / wine
  sauv:   'sauvignon',
  cab:    'cabernet',
  sav:    'sauvignon',
  chard:  'chardonnay',
  // brands / spirits
  jw:      'johnnie walker',
  absolut: 'absolute',
  // units / packaging
  ltr:    'litre',
  ltrs:   'litre',
  litres: 'litre',
  l:      'litre',
  ml:     'ml',
  pk:     'pack',
  pks:    'pack',
  packs:  'pack',
  btl:    'bottle',
  btls:   'bottle',
  bottles:'bottle',
  cans:   'can',
  // common joiners we want to drop
  and:    '',
  the:    '',
  of:     '',
};

/**
 * Normalize a product-name string into an array of canonical tokens.
 * Splits letter/number boundaries ("1L" → "1 litre", "750ml" → "750 ml")
 * and applies the abbreviation table.
 */
function normalizeTokens(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')      // punctuation → space
    .replace(/(\d)([a-z])/g, '$1 $2') // 1l    → 1 l
    .replace(/([a-z])(\d)/g, '$1 $2') // x750  → x 750
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .flatMap(t => {
      const exp = Object.prototype.hasOwnProperty.call(ABBREVIATIONS, t)
        ? ABBREVIATIONS[t]
        : t;
      return exp ? exp.split(' ') : [];
    });
}

/**
 * Similarity between two product-name strings, in [0, 1].
 *
 * Combines two signals so abbreviated queries still match fuller names:
 *   • Jaccard overlap of the token sets
 *   • Query coverage — what fraction of the *query* tokens appear in the
 *     candidate (directional; tolerates the candidate having extra words
 *     like volume/pack suffixes the query omits).
 * Numbers (volumes, pack sizes) are tokens too, so "1L" vs "750ml" differ.
 */
function similarity(a, b) {
  const A = new Set(normalizeTokens(a));
  const B = new Set(normalizeTokens(b));
  if (A.size === 0 || B.size === 0) return 0;

  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;

  const union    = A.size + B.size - inter;
  const jaccard  = union === 0 ? 0 : inter / union;
  const coverage = inter / A.size; // how much of the query the candidate covers

  return Math.max(jaccard, 0.9 * coverage);
}

/**
 * Given an array of { name, price, url } candidates, return the best
 * match for `query` (score ≥ MIN_SCORE) or null.
 */
// Lowered from 0.28 — the coverage signal above keeps false positives in
// check while letting abbreviated names through.
const MIN_SCORE = 0.2;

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
