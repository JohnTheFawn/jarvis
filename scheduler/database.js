const { randomUUID } = require('node:crypto');
const db = require('../database');
const { nextRun, Schedule } = require('./models');

const leaseSeconds = 30;

/** @import { RunStatus } from './types' */
/** @typedef {{name: string, next_run_at: string, enabled?: boolean}} NextJob */
/** @typedef {import('./types').Schedule & {
 *   id: number, run_id: string, manual: boolean, claimed_at: string, next_run_at: string,
 *   locked_by: string, lock_token: string
 * }} ClaimedJob */

/**
 * Commit the callback or roll back on failure.
 * @template T
 * @param {(client: import('pg').PoolClient) => Promise<T>} action - Database work
 * @returns {Promise<T>}
 */
async function transaction(action) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await action(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Find available jobs due within the polling window.
 * @param {string[]} handlerNames - Registered handlers
 * @param {number} seconds - Lookahead
 * @returns {Promise<NextJob[]>}
 */
async function upcoming(handlerNames, seconds) {
  const { rows } = await db.query(`
    SELECT name, next_run_at FROM scheduled_jobs
    WHERE enabled AND handler = ANY($1::text[])
      AND next_run_at <= NOW() + $2 * INTERVAL '1 second'
      AND (locked_until IS NULL OR locked_until <= NOW())
    ORDER BY next_run_at, id
  `, [handlerNames, seconds]);
  return rows;
}

/**
 * Lease a job and open its run record.
 * @param {string|number} key - Job name or ID
 * @param {string} workerId - Lease owner
 * @param {boolean} [manual=false] - Ignore due time
 * @returns {Promise<ClaimedJob|null>} Null when unavailable.
 */
function claim(key, workerId, manual = false) {
  return transaction(async client => {
    const { rows: [job] } = await client.query(`
      SELECT *, NOW() AS claimed_at FROM scheduled_jobs
      WHERE ${typeof key === 'number' ? 'id' : 'name'} = $1 AND enabled AND ($2 OR next_run_at <= NOW())
        AND (locked_until IS NULL OR locked_until <= NOW())
      FOR UPDATE SKIP LOCKED
    `, [key, manual]);
    if (!job) return null;
    nextRun(Schedule.parse(job));
    if (job.lock_token) {
      await client.query(`
        UPDATE scheduled_job_runs SET status = 'interrupted', finished_at = NOW(),
          updated_at = NOW(), error = 'Worker lease expired'
        WHERE lock_token = $1 AND status = 'running'
      `, [job.lock_token]);
    }
    const token = randomUUID();
    await client.query(`
      UPDATE scheduled_jobs SET locked_by = $2, lock_token = $3,
        locked_until = NOW() + $4 * INTERVAL '1 second', last_run_at = NOW(), updated_at = NOW()
      WHERE id = $1
    `, [job.id, workerId, token, leaseSeconds]);
    const run = await client.query(`
      INSERT INTO scheduled_job_runs (job_id, worker_id, lock_token, scheduled_for, manual)
      SELECT id, locked_by, lock_token, CASE WHEN $2 THEN NOW() ELSE next_run_at END, $2
      FROM scheduled_jobs WHERE id = $1
      RETURNING id
    `, [job.id, manual]);
    return { ...job, run_id: run.rows[0].id, locked_by: workerId, lock_token: token, manual };
  });
}

/**
 * Extend an active lease.
 * @param {ClaimedJob} job
 * @returns {Promise<boolean>} Whether the lease was renewed.
 */
async function renew(job) {
  const result = await db.query(`
    UPDATE scheduled_jobs SET locked_until = NOW() + $3 * INTERVAL '1 second', updated_at = NOW()
    WHERE id = $1 AND lock_token = $2 AND locked_until > NOW()
  `, [job.id, job.lock_token, leaseSeconds]);
  return result.rowCount === 1;
}

/**
 * Record the outcome and release the lease.
 * @param {ClaimedJob} job
 * @param {RunStatus} status
 * @param {unknown} [result] - Handler output
 * @param {string|null} [error] - Failure message
 * @returns {Promise<NextJob|null>} Null after lease loss.
 */
function finish(job, status, result = null, error = null) {
  return transaction(async client => {
    const { rows: [current] } = await client.query(`
      SELECT *, NOW() AS finished_at FROM scheduled_jobs
      WHERE id = $1 AND lock_token = $2 AND locked_until > NOW() FOR UPDATE
    `, [job.id, job.lock_token]);
    if (!current) return null;

    let next = nextRun(current, current.finished_at);
    let retries = 0;
    if (job.manual && current.next_run_at > current.finished_at) {
      // An early manual run should not consume a future retry or scheduled occurrence.
      next = current.next_run_at;
      retries = current.retry_count;
    } else if (!job.manual && status !== 'completed' && current.retry_count < current.max_retries) {
      next = new Date(Date.parse(current.finished_at) + current.retry_delay_seconds * 1000);
      retries = current.retry_count + 1;
    }
    await client.query(`
      UPDATE scheduled_job_runs SET status = $2, result = $3, error = $4,
        finished_at = NOW(), updated_at = NOW() WHERE lock_token = $1
    `, [job.lock_token, status, JSON.stringify(result), error]);
    const { rows: [updated] } = await client.query(`
      UPDATE scheduled_jobs SET locked_by = NULL, locked_until = NULL, lock_token = NULL,
        next_run_at = $2, retry_count = $3, updated_at = NOW()
      WHERE id = $1 RETURNING name, enabled, next_run_at
    `, [job.id, next, retries]);
    return updated;
  });
}

module.exports = { transaction, upcoming, claim, renew, finish, leaseSeconds };
