/**
 * Standalone scraper test — run directly with Node:
 *
 *   node server/scraper/test-scrape.js
 *
 * Searches superliquor.co.nz for "Absolut Vodka" and prints the result.
 * Requires Chrome/Chromium to be available (system install or Puppeteer bundled).
 *
 * Set PUPPETEER_EXECUTABLE_PATH if your Chrome is in a non-standard location, e.g.:
 *   PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser node server/scraper/test-scrape.js
 */

// Allow running from any working directory
process.chdir(__dirname + '/..');

const { scrape } = require('./sites/superliquor');
const { closeBrowser } = require('./browser');

const PRODUCT = 'Absolut Vodka 1L';

(async () => {
  console.log('═'.repeat(60));
  console.log(`GIMME Scraper Test`);
  console.log(`Site:    superliquor.co.nz`);
  console.log(`Product: ${PRODUCT}`);
  console.log('═'.repeat(60));
  console.log();

  const start = Date.now();
  let result = null;
  let error  = null;

  try {
    result = await scrape(PRODUCT);
  } catch (err) {
    error = err;
  } finally {
    await closeBrowser();
  }

  const elapsed = ((Date.now() - start) / 1000).toFixed(1);
  console.log();
  console.log('─'.repeat(60));
  console.log(`Completed in ${elapsed}s`);

  if (error) {
    console.error('ERROR:', error.message);
    process.exit(1);
  }

  if (result) {
    console.log('✅ MATCH FOUND');
    console.log(`   Product:  ${result.found_name}`);
    console.log(`   Price:    $${result.price}`);
    console.log(`   URL:      ${result.url}`);
  } else {
    console.log('⚠️  No match found (site may be blocking this environment)');
    console.log('   This will work once deployed to Railway — see README.');
  }

  process.exit(0);
})();
