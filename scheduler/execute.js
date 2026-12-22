const { Worker } = require('node:worker_threads');
const { createLogger } = require('../logger');
const { renew, finish, leaseSeconds } = require('./database');
const log = createLogger('Scheduler', 'green');

// A separate thread keeps CPU-bound handlers from blocking polls or heartbeats.
function runTask(job, signal) {
  const worker = new Worker(require.resolve('./task'), {
    workerData: { name: job.name, scheduled_for: job.manual ? job.claimed_at : job.next_run_at },
  });
  let timeout;
  let heartbeat;
  let stop;
  const outcome = new Promise(resolve => {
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
  return outcome.finally(async () => {
    clearTimeout(timeout);
    clearInterval(heartbeat);
    signal?.removeEventListener('abort', stop);
    await worker.terminate();
  });
}

async function execute(job, signal) {
  log.info('Started', job.name);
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
