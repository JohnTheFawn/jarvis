const { z } = require('zod');
const { CronExpressionParser } = require('cron-parser');

const timezone = z.string().refine(zone => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, 'Invalid scheduler timezone');

const Settings = z.object({
  SCHEDULER_POLL_INTERVAL_SECONDS: z.coerce.number().int().min(1).max(2147483).default(60),
  SCHEDULER_MAX_CONCURRENCY: z.coerce.number().int().positive().default(3),
  SCHEDULER_TIMEZONE: timezone.default('America/New_York'),
});

const Schedule = z.object({
  name: z.string().min(1),
  description: z.string(),
  cron: z.string().trim().regex(/^\S+(?:\s+\S+){4}$/, 'Expected five cron fields'),
  timezone,
  enabled: z.boolean().default(true),
  timeout_seconds: z.int().min(1).max(2147483).default(300),
  max_retries: z.int().nonnegative().default(3),
  retry_delay_seconds: z.int().positive().default(60),
});

function nextRun(job, after = new Date()) {
  return CronExpressionParser.parse(job.cron, {
    currentDate: after, tz: job.timezone,
  }).next().toDate();
}

module.exports = { Settings, Schedule, nextRun };
