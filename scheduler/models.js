const { z } = require('zod');
const { CronExpressionParser } = require('cron-parser');
const cronstrue = require('cronstrue');
const { handlers } = require('./registry');
const { Timestamps, UtcDateTime } = require('../models/common');

/** @typedef {z.infer<typeof timezone>} timezone */
const timezone = z.string().max(100).refine(zone => {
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
});

const Timing = z.strictObject({
  cron: z.string().trim().max(200).regex(/^\S+(?:\s+\S+){4}$/, 'Expected five cron fields'),
  timezone,
});

/** @typedef {z.infer<typeof Fields>} Fields */
const Fields = Timing.extend({
  name: z.string().trim().min(1).max(160),
  description: z.string().max(2000),
  handler: z.string().min(1),
  parameters: z.record(z.string(), z.unknown()),
  enabled: z.boolean(),
  timeout_seconds: z.int().min(1).max(2147483),
  max_retries: z.int().nonnegative().max(2147483647),
  retry_delay_seconds: z.int().positive().max(2147483),
});

const CreateJob = Fields.extend({
  description: Fields.shape.description.default(''),
  parameters: Fields.shape.parameters.default({}),
  enabled: z.boolean().default(true),
  timeout_seconds: Fields.shape.timeout_seconds.default(300),
  max_retries: Fields.shape.max_retries.default(0),
  retry_delay_seconds: Fields.shape.retry_delay_seconds.default(60),
  timezone: timezone.default('America/New_York'),
});
const UpdateJob = Fields.partial().refine(value => Object.keys(value).length > 0, 'Empty update');
const Schedule = Fields.strip().superRefine((job, ctx) => {
  const definition = handlers.get(job.handler);
  if (!definition) {
    ctx.addIssue({ code: 'custom', path: ['handler'], message: 'Unknown handler' });
    return;
  }
  const result = definition.parameters.safeParse(job.parameters);
  if (!result.success) {
    for (const issue of result.error.issues) ctx.addIssue({ ...issue, path: ['parameters', ...issue.path] });
  }
});

/** @import { Timing } from './types' */
/** @typedef {{cron_description: string, occurrences: string[]}} SchedulePreview */

/**
 * Find the next cron occurrence.
 * @param {Timing} job - Cron and time zone
 * @param {Date|string} [after] - Exclusive starting point
 * @returns {Date}
 */
function nextRun(job, after = new Date()) {
  return CronExpressionParser.parse(job.cron, {
    currentDate: after, tz: job.timezone,
  }).next().toDate();
}

/**
 * Describe a schedule and its next five runs.
 * @param {Timing} job
 * @returns {SchedulePreview}
 */
function preview(job) {
  const interval = CronExpressionParser.parse(job.cron, { tz: job.timezone });
  return {
    cron_description: cronstrue.toString(job.cron),
    occurrences: Array.from({ length: 5 }, () => interval.next().toDate().toISOString()),
  };
}

const RunStatus = z.enum(['running', 'completed', 'failed', 'timed_out', 'interrupted']);
const Run = z.object({
  ...Timestamps.shape,
  id: z.string(), job_id: z.int(), job_name: z.string(), worker_id: z.string(),
  scheduled_for: UtcDateTime, started_at: UtcDateTime, finished_at: UtcDateTime.nullable(),
  duration_ms: z.coerce.number().nullable(), manual: z.boolean(), status: RunStatus,
  result: z.unknown().optional(), error: z.string().nullable(),
});
const Job = Fields.strip().extend({
  ...Timestamps.shape,
  id: z.int(), next_run_at: UtcDateTime, last_run_at: UtcDateTime.nullable(),
  locked_by: z.string().nullable(), locked_until: UtcDateTime.nullable(), retry_count: z.int(),
  last_status: RunStatus.nullable(), last_duration_ms: z.coerce.number().nullable(),
  state: z.enum(['running', 'disabled', 'idle', 'stale', 'overdue', 'retrying', 'failed', 'unavailable']),
  cron_description: z.string().nullable(),
});

module.exports = { Settings, Timing, CreateJob, UpdateJob, Schedule, Job, Run, RunStatus, nextRun, preview };
