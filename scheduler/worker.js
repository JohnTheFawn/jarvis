const { randomUUID } = require('node:crypto');
const { createLogger } = require('../logger');
const { handlers } = require('./registry');
const store = require('./database');
const execute = require('./execute');
const log = createLogger('Scheduler', 'green');

/** @import { Settings } from './types' */
/** @import { NextJob } from './database' */

/**
 * Start polling and return the shutdown function.
 * @param {Settings} settings - Polling and concurrency limits
 * @returns {() => Promise<void>}
 */
function startWorker(settings) {
  const seconds = settings.SCHEDULER_POLL_INTERVAL_SECONDS;
  const interval = seconds * 1000;
  const limit = settings.SCHEDULER_MAX_CONCURRENCY;
  const workerId = randomUUID();
  const controller = new AbortController();
  const timers = new Map();
  const active = new Map();
  let pollTimer;
  let polling;

  /**
   * Set a timer within the current polling window.
   * @param {NextJob} job
   */
  function schedule(job) {
    if (controller.signal.aborted || active.has(job.name)) return;
    const delay = Date.parse(job.next_run_at) - Date.now();
    if (delay > interval || job.enabled === false) return;
    const existing = timers.get(job.name);
    if (existing?.time === job.next_run_at) return;
    clearTimeout(existing?.timer);
    const entry = { time: job.next_run_at };
    // A timer can wake slightly early. Do not lose the job until the next poll.
    /** Recheck the due time before dispatch. */
    function wake() {
      const remaining = Date.parse(entry.time) - Date.now();
      if (remaining > 0) entry.timer = setTimeout(wake, Math.min(interval, remaining));
      else dispatch();
    }
    entry.timer = setTimeout(wake, Math.max(0, delay));
    timers.set(job.name, entry);
  }

  /** Start due jobs up to the concurrency limit. */
  function dispatch() {
    if (controller.signal.aborted) return;
    for (const [name, entry] of timers) {
      if (active.size >= limit) return;
      const delay = Date.parse(entry.time) - Date.now();
      if (delay > 0) continue;
      clearTimeout(entry.timer);
      timers.delete(name);
      const work = run(name);
      active.set(name, work);
    }
  }

  /**
   * Claim a job and schedule its next run.
   * @param {string} name - Job name
   * @returns {Promise<void>}
   */
  async function run(name) {
    let next;
    try {
      const job = await store.claim(name, workerId);
      if (job) ({ next } = await execute(job, controller.signal));
    } catch (error) {
      log.error('Execution failed:', name, error.message);
    } finally {
      active.delete(name);
      if (next) schedule(next);
      dispatch();
    }
  }

  /**
   * Load due jobs and dispatch available work.
   * @returns {Promise<void>}
   */
  async function poll() {
    try {
      const jobs = await store.upcoming([...handlers.keys()], seconds);
      jobs.forEach(schedule);
      dispatch();
    } catch (error) {
      log.error('Poll failed:', error.message);
    }
  }

  /**
   * Keep polls spaced without overlapping.
   * @returns {Promise<void>}
   */
  async function tick() {
    const started = Date.now();
    polling = poll();
    await polling;
    if (!controller.signal.aborted) {
      pollTimer = setTimeout(tick, Math.max(0, started + interval - Date.now()));
    }
  }

  log.info('Polling every', seconds, 'seconds');
  tick();
  /**
   * Cancel timers and wait for active runs.
   * @returns {Promise<void>}
   */
  return async function stop() {
    controller.abort();
    clearTimeout(pollTimer);
    for (const entry of timers.values()) clearTimeout(entry.timer);
    timers.clear();
    await polling;
    await Promise.allSettled(active.values());
  };
}

module.exports = startWorker;
