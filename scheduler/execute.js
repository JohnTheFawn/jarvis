const { Worker } = require('node:worker_threads');
const { createLogger } = require('../logger');
const { renew, finish, leaseSeconds } = require('./database');
const log = createLogger('Scheduler', 'green');

// A separate thread keeps CPU-bound handlers from blocking polls or heartbeats.
/** @import { ClaimedJob, NextJob } from './database' */
/** @typedef {{status: import('./types').RunStatus, result?: unknown, error?: string}} Outcome */

/**
 * Run a handler in a thread while renewing its lease.
 * @param {ClaimedJob} job
 * @param {AbortSignal} [signal] - Shutdown signal
 * @returns {Promise<Outcome>}
 */
function runTask(job, signal) {
  const worker = new Worker(require.resolve('./task'), {
    workerData: {
      name: job.name, scheduled_for: job.manual ? job.claimed_at : job.next_run_at,
      lock_token: job.lock_token,
      handler: job.handler, parameters: job.parameters,
    },
  });
  let timeout;
  let heartbeat;
  let stop;
  const outcome = new Promise(resolve => {
    /** Mark the run interrupted on shutdown. */
    stop = () => resolve({ status: 'interrupted', error: 'Worker shutdown' });
    signal?.addEventListener('abort', stop, { once: true });
    if (signal?.aborted) stop();
    worker.once('message', json => resolve({ status: 'completed', result: JSON.parse(json) }));
    worker.once('error', error => resolve({ status: 'failed', error: error.message }));
    worker.once('exit', code => resolve({ status: 'failed', error: 'Unexpected worker exit: ' + code }));
    timeout = setTimeout(() => resolve({
      status: 'timed_out', error: 'Execution timeout',
    }), job.timeout_seconds * 1000);
    heartbeat = setInterval(async () => {
      try {
        if (await renew(job)) return;
      } catch (error) {
        log.error('Heartbeat failed:', error.message);
      }
      resolve({ status: 'interrupted', error: 'Lease renewal failed' });
    }, leaseSeconds * 1000 / 3);
  });
  return outcome.then(async result => {
    clearTimeout(timeout);
    clearInterval(heartbeat);
    signal?.removeEventListener('abort', stop);
    if (result.status === 'timed_out' || result.status === 'interrupted') {
      // Give handlers time to stop child processes and release claimed work.
      const { once } = require('node:events');
      const { setTimeout: sleep } = require('node:timers/promises');
      const settled = Promise.race([once(worker, 'message'), once(worker, 'exit'), sleep(5000, null, { ref: false })]);
      worker.postMessage('abort');
      await settled.catch(() => {});
    }
    await worker.terminate();
    return result;
  });
}

/**
 * Run a claimed job and persist its outcome.
 * @param {ClaimedJob} job
 * @param {AbortSignal} [signal] - Shutdown signal
 * @returns {Promise<{next: NextJob|null, success: boolean}>}
 */
async function execute(job, signal) {
  log.info('Started', job.name);
  /** @type {Outcome} */
  let outcome;
  try {
    outcome = await runTask(job, signal);
  } catch (error) {
    outcome = { status: 'failed', error: error.message };
  }
  const { status, result, error } = outcome;
  const next = await finish(job, status, result, error);
  if (!next) log.warn('Lost lease:', job.name);
  else if (error) log.error(job.name, status, error);
  else log.success('Completed', job.name);
  return { next, success: !!next && status === 'completed' };
}

module.exports = execute;
