/**
 * Puppeteer browser singleton manager.
 *
 * Provides a shared, stealth-enabled browser instance for the duration of a
 * scrape run.  Call getBrowser() to get (or lazily create) the browser, and
 * closeBrowser() when the scrape is done.
 */
const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const fs = require('fs');

puppeteer.use(StealthPlugin());

// ── Executable-path resolution ────────────────────────────────────────────────
function resolveChromePath() {
  // 1. Explicit env override (set in Docker via ENV PUPPETEER_EXECUTABLE_PATH)
  if (process.env.PUPPETEER_EXECUTABLE_PATH) {
    console.log('[browser] Using PUPPETEER_EXECUTABLE_PATH:', process.env.PUPPETEER_EXECUTABLE_PATH);
    return process.env.PUPPETEER_EXECUTABLE_PATH;
  }

  // 2. Common system paths (Linux/Mac/Windows)
  const candidates = [
    '/usr/bin/chromium-browser',           // Alpine Linux (Docker)
    '/usr/bin/chromium',                   // Debian/Ubuntu
    '/usr/bin/google-chrome-stable',       // Ubuntu Chrome
    '/usr/bin/google-chrome',
    '/usr/local/bin/chromium',
    '/snap/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',  // macOS
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',     // Windows
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      console.log('[browser] Found system Chrome:', p);
      return p;
    }
  }

  // 3. Fall back to puppeteer's bundled Chromium (only present if not skipped)
  console.log('[browser] No system Chrome found — using puppeteer bundled Chrome');
  return undefined;
}

// ── Launch args safe for headless containers ──────────────────────────────────
const LAUNCH_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',       // use /tmp instead of /dev/shm (avoids OOM in Docker)
  '--disable-accelerated-2d-canvas',
  '--disable-gpu',
  '--no-first-run',
  '--no-zygote',
  '--disable-extensions',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--ignore-certificate-errors',   // handle self-signed / proxy-intercept TLS certs
  '--window-size=1280,900',
];

// ── Singleton ─────────────────────────────────────────────────────────────────
let _browser = null;

async function getBrowser() {
  // NOTE: puppeteer-extra does not proxy Browser.isConnected(), so calling it
  // throws "_browser.isConnected is not a function". The 'disconnected' event
  // listener below already nulls _browser on disconnect, so a truthiness check
  // is sufficient and safe.
  if (_browser) return _browser;

  const executablePath = resolveChromePath();

  console.log('[browser] Launching Puppeteer (stealth mode)…');
  _browser = await puppeteer.launch({
    headless: true,
    executablePath,
    args: LAUNCH_ARGS,
    defaultViewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: true,
    timeout: 30_000,
  });

  const version = await _browser.version();
  console.log('[browser] Launched:', version);

  _browser.on('disconnected', () => {
    console.log('[browser] Browser disconnected');
    _browser = null;
  });

  return _browser;
}

async function closeBrowser() {
  if (_browser) {
    console.log('[browser] Closing browser');
    await _browser.close().catch(() => {});
    _browser = null;
  }
}

/**
 * Open a new page with standard settings.
 * Caller is responsible for page.close().
 */
async function newPage() {
  const browser = await getBrowser();
  const page = await browser.newPage();

  // Extra stealth: set a realistic Accept-Language and platform
  await page.setExtraHTTPHeaders({
    'Accept-Language': 'en-NZ,en-GB;q=0.9,en;q=0.8',
  });

  // Intercept and abort resource types we don't need (speeds up scraping)
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const type = req.resourceType();
    if (['image', 'media', 'font', 'stylesheet'].includes(type)) {
      req.abort();
    } else {
      req.continue();
    }
  });

  return page;
}

module.exports = { getBrowser, closeBrowser, newPage };
