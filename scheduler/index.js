const { randomUUID } = require('node:crypto');
const db = require('../database');
const migrate = require('../database/migrate');
const { createLogger } = require('../logger');
const { Settings } = require('./models');
const { claim } = require('./database');
const execute = require('./execute');
const startWorker = require('./worker');
const log = createLogger('Scheduler', 'green');

/**
 * Apply migrations and start the selected service or command.
 * @param {string} [mode] - Startup mode
 * @param {string} [name] - Manual job name
 * @returns {Promise<void>}
 */
async function start(mode = 'both', name) {
  await migrate();
  const settings = mode === 'server' ? null : Settings.parse(process.env);

  if (mode === 'list') {
    const { rows } = await db.query(`
      SELECT name, handler, parameters, enabled, cron, timezone, next_run_at, last_run_at, locked_by
      FROM scheduled_jobs ORDER BY name
    `);
    console.table(rows);
    return db.end();
  }
  if (mode === 'run') {
    if (!name) throw new Error('Expected a job name. See npm run jobs:list');
    const job = await claim(name, randomUUID(), true);
    if (!job) throw new Error('Job is missing, disabled or already claimed');
    const controller = new AbortController();
    /** Cancel the manual run. */
    const abort = () => controller.abort();
    process.once('SIGINT', abort);
    process.once('SIGTERM', abort);
    try {
      if (!(await execute(job, controller.signal)).success) process.exitCode = 1;
    } finally {
      process.off('SIGINT', abort);
      process.off('SIGTERM', abort);
    }
    return db.end();
  }

  let server;
  if (mode !== 'worker') {
    const { once } = require('node:events');
    server = require('../index').listen(3000, '127.0.0.1');
    await once(server, 'listening');
    createLogger('Jarvis').success('Listening on', 'http://127.0.0.1:3000');
  }
  const stop = mode === 'server' ? null : startWorker(settings);
  /**
   * Stop accepting work and close the database.
   * @returns {Promise<void>}
   */
  async function shutdown() {
    process.off('SIGINT', shutdown);
    process.off('SIGTERM', shutdown);
    const closed = server && new Promise(resolve => server.close(resolve));
    const manual = server && require('./routes').stopManualRuns();
    await Promise.all([closed, stop?.(), manual]);
    await db.end();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

/**
 * Run the CLI and report startup failures.
 * @param {string} [mode] - Startup mode
 * @param {string} [name] - Manual job name
 */
function main(mode, name) {
  start(mode, name).catch(async error => {
    log.error('Startup or command failed:', error.message);
    process.exitCode = 1;
    await db.end();
  });
}

if (require.main === module) main(process.argv[2], process.argv[3]);

module.exports = main;
