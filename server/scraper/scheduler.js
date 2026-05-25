/**
 * Weekly price-scrape scheduler.
 * Fires every Monday at 07:00 NZ time (UTC+12/+13 DST).
 * NZ Standard Time = UTC+12  → 07:00 NZST = 19:00 UTC Sunday
 * NZ Daylight Time = UTC+13  → 07:00 NZDT = 18:00 UTC Sunday
 *
 * We schedule at 19:00 UTC on Sunday which covers NZST.
 * Adjust the cron expression if you need exact DST handling.
 */
const cron = require('node-cron');
const { runScrape } = require('./index');

// '0 19 * * 0' = 19:00 UTC every Sunday = 07:00 Monday NZST
const SCHEDULE = process.env.SCRAPE_CRON ?? '0 19 * * 0';

let task = null;

function startScheduler() {
  if (!cron.validate(SCHEDULE)) {
    console.error('[scheduler] Invalid SCRAPE_CRON expression:', SCHEDULE);
    return;
  }

  task = cron.schedule(SCHEDULE, async () => {
    console.log('[scheduler] Weekly scrape triggered at', new Date().toISOString());
    try {
      await runScrape();
    } catch (err) {
      console.error('[scheduler] Weekly scrape error:', err.message);
    }
  });

  console.log(`[scheduler] Weekly scrape scheduled (${SCHEDULE} UTC)`);
}

function stopScheduler() {
  task?.stop();
}

module.exports = { startScheduler, stopScheduler };
