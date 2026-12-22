const { Schedule, nextRun } = require('./models');

const jobs = [
  ...require('../modules/gibson/schedules'),
  ...require('../modules/youtube/schedules'),
];

const handlers = new Map(jobs.map(job => [job.name, job.handler]));
if (handlers.size !== jobs.length) throw new Error('Duplicate scheduler job name');

async function register(db, timezone) {
  for (const definition of jobs) {
    const job = Schedule.parse({ timezone, ...definition });
    await db.query(`
      INSERT INTO scheduled_jobs (name, description, cron, timezone, enabled,
        timeout_seconds, max_retries, retry_delay_seconds, next_run_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (name) DO NOTHING
    `, [job.name, job.description, job.cron, job.timezone, job.enabled,
      job.timeout_seconds, job.max_retries, job.retry_delay_seconds, nextRun(job)]);
  }
}

module.exports = { handlers, register };
