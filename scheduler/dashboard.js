const cronstrue = require('cronstrue');
const db = require('../database');
const { handlers } = require('./registry');
const { Job, Run } = require('./models');

/** @import * as Types from './types' */
/** @typedef {{items: Types.Run[], limit: number, offset: number, has_more: boolean}} RunPage */
/** @typedef {Pick<Types.Job, 'enabled'|'handler'|'locked_until'|'retry_count'|'last_status'> & {
 *   active: boolean, due: boolean
 * }} JobStateRow */

/**
 * Choose the job's dashboard status.
 * @param {JobStateRow} row - Job and lease flags
 * @returns {Types.Job['state']}
 */
function state(row) {
  if (row.active) return 'running';
  if (!row.enabled) return 'disabled';
  if (!handlers.has(row.handler)) return 'unavailable';
  if (row.locked_until) return 'stale';
  if (row.retry_count) return 'retrying';
  if (row.due) return 'overdue';
  if (['failed', 'interrupted', 'timed_out'].includes(row.last_status)) return 'failed';
  return 'idle';
}

/**
 * Load job summaries with the latest outcome.
 * @param {number} [id] - Optional job ID
 * @param {import('pg').Pool|import('pg').PoolClient} [client] - Query connection
 * @returns {Promise<Types.Job[]>}
 */
async function jobs(id, client = db) {
  const { rows } = await client.query(`
    SELECT j.*, j.locked_until > NOW() AS active, j.next_run_at <= NOW() AS due,
           last.status AS last_status, last.duration_ms AS last_duration_ms
    FROM scheduled_jobs j
    LEFT JOIN LATERAL (
      SELECT status, duration_ms FROM scheduled_job_runs
      WHERE job_id = j.id ORDER BY started_at DESC, id DESC LIMIT 1
    ) last ON TRUE
    WHERE ($1::int IS NULL OR j.id = $1) ORDER BY j.name
  `, [id]);
  return rows.map(row => Job.parse({
    ...row, state: state(row),
    cron_description: cronstrue.toString(row.cron, { throwExceptionOnParseError: false }),
  }));
}

/**
 * Count jobs and outcomes over the last day.
 * @returns {Promise<Record<string, number|string>>}
 */
async function stats() {
  const { rows: [counts] } = await db.query(`
    SELECT COUNT(*)::int AS total_jobs, COUNT(*) FILTER (WHERE enabled)::int AS enabled_jobs,
      COUNT(*) FILTER (WHERE locked_until > NOW())::int AS running_jobs,
      (SELECT COUNT(*)::int FROM scheduled_job_runs WHERE finished_at >= NOW() - INTERVAL '24 hours'
        AND status = 'completed') AS completed_24h,
      (SELECT COUNT(*)::int FROM scheduled_job_runs WHERE finished_at >= NOW() - INTERVAL '24 hours'
        AND status IN ('failed','timed_out','interrupted')) AS failed_24h,
      NOW() AS server_time
    FROM scheduled_jobs
  `);
  return counts;
}

/**
 * Page through matching executions.
 * @param {import('./routes').filters} filter - Validated filters
 * @returns {Promise<RunPage>}
 */
async function runs(filter) {
  const { job_id, status, manual, worker_id, from, to, limit, offset } = filter;
  const { rows } = await db.query(`
    SELECT r.id, j.name AS job_name, r.job_id, r.worker_id, r.manual, r.status, r.error,
           r.scheduled_for, r.started_at, r.finished_at, r.duration_ms, r.created_at, r.updated_at
    FROM scheduled_job_runs r JOIN scheduled_jobs j ON j.id = r.job_id
    WHERE ($1::int IS NULL OR r.job_id = $1)
      AND ($2::text IS NULL OR r.status = $2)
      AND ($3::boolean IS NULL OR r.manual = $3)
      AND ($4::text IS NULL OR r.worker_id = $4)
      AND ($5::timestamptz IS NULL OR r.started_at >= $5)
      AND ($6::timestamptz IS NULL OR r.started_at < $6)
    ORDER BY r.started_at DESC, r.id DESC LIMIT $7 OFFSET $8
  `, [job_id, status, manual, worker_id, from, to, limit + 1, offset]);
  return { items: rows.slice(0, limit).map(row => Run.parse(row)), limit, offset, has_more: rows.length > limit };
}

/**
 * Look up one execution with its result.
 * @param {string} id - Run ID
 * @returns {Promise<Types.Run|undefined>}
 */
async function run(id) {
  const { rows: [row] } = await db.query(`
    SELECT r.*, j.name AS job_name FROM scheduled_job_runs r
    JOIN scheduled_jobs j ON j.id = r.job_id WHERE r.id = $1
  `, [id]);
  return row && Run.parse(row);
}

module.exports = { jobs, stats, runs, run };
