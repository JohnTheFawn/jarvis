const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const db = require('../database');
const migrate = require('../database/migrate');
const { Settings, nextRun, Schedule } = require('../scheduler/models');
const { claim, renew, finish, upcoming } = require('../scheduler/database');
const startWorker = require('../scheduler/worker');
const execute = require('../scheduler/execute');

const name = 'gibson.check_integrity';

test('cron uses the next bus after completion and respects local time', () => {
  const settings = Settings.parse({});
  assert.equal(settings.SCHEDULER_POLL_INTERVAL_SECONDS, 60);
  assert.equal(Settings.parse({ SCHEDULER_POLL_INTERVAL_SECONDS: '15' }).SCHEDULER_POLL_INTERVAL_SECONDS, 15);
  assert.throws(() => Settings.parse({ SCHEDULER_POLL_INTERVAL_SECONDS: '0' }));
  const job = { cron: '*/5 * * * *', timezone: 'America/New_York' };
  assert.equal(nextRun(job, '1995-09-15T12:12:00Z').toISOString(), '1995-09-15T12:15:00.000Z');
  assert.equal(nextRun({ ...job, cron: '37 13 * * *' }, '1995-09-15T12:00:00Z').toISOString(), '1995-09-15T17:37:00.000Z');
  assert.throws(() => Schedule.parse({ ...job, name, description: '', cron: '* * * * * *' }));
});

test('scheduler coordination in PostgreSQL', async t => {
  if (!process.env.PGDATABASE) return t.skip('Set PGDATABASE to run the PostgreSQL tests');
  const schema = 'jarvis_test_' + randomUUID().replaceAll('-', '');
  db.options.options += ' -c search_path=' + schema;
  await db.query(`CREATE SCHEMA ${schema}`);
  t.after(async () => {
    try {
      await db.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await db.end();
    }
  });
  await migrate();
  /** Read the test schedule. */
  const job = async () => (await db.query('SELECT * FROM scheduled_jobs WHERE name = $1', [name])).rows[0];
  /** Read executions in insertion order. */
  const history = async () => (await db.query('SELECT * FROM scheduled_job_runs ORDER BY id')).rows;
  /** Move the test schedule into the past. */
  const due = () => db.query("UPDATE scheduled_jobs SET next_run_at = NOW() - INTERVAL '2 hours' WHERE name = $1", [name]);

  await t.test('lookahead reads without reserving or starting a future job', async () => {
    await db.query("UPDATE scheduled_jobs SET next_run_at = NOW() + INTERVAL '30 minutes'");
    assert.equal((await upcoming([name], 60)).length, 0);
    await db.query("UPDATE scheduled_jobs SET next_run_at = NOW() + INTERVAL '30 seconds'");
    assert.equal((await upcoming([name], 60)).length, 1);
    assert.equal(await claim(name, 'Cereal Killer'), null);
    assert.equal((await job()).locked_by, null);
    assert.deepEqual(await history(), []);
    await db.query('UPDATE scheduled_jobs SET enabled = FALSE');
    await migrate();
    assert.equal((await job()).enabled, false);
    assert.equal(await claim(name, 'Cereal Killer', true), null);
    await db.query('UPDATE scheduled_jobs SET enabled = TRUE WHERE name = $1', [name]);
  });

  await t.test('competing workers claim one overdue run without replaying the backlog', async () => {
    await due();
    const scheduled = (await job()).next_run_at;
    const claims = await Promise.all(['Crash', 'Burn'].map(id => claim(name, id)));
    assert.equal(claims.filter(Boolean).length, 1);
    const winner = claims.find(Boolean);
    assert.equal(await renew(winner), true);
    await finish(winner, 'completed', { secure: true });
    const runs = await history();
    assert.equal(runs.length, 1);
    assert.equal(runs[0].scheduled_for, scheduled);
    assert.ok(runs[0].scheduled_for < runs[0].started_at);
    assert.ok((await job()).next_run_at > runs[0].finished_at);
    assert.equal((await job()).lock_token, null);
  });

  await t.test('expired leases fence stale workers and record interruptions', async () => {
    await due();
    const old = await claim(name, 'Crash');
    await db.query("UPDATE scheduled_jobs SET locked_until = NOW() - INTERVAL '1 minute' WHERE name = $1", [name]);
    const replacement = await claim(name, 'Burn');
    assert.equal(await renew(old), false);
    assert.equal(await finish(old, 'completed'), null);
    assert.equal((await job()).lock_token, replacement.lock_token);
    assert.equal((await history()).at(-2).status, 'interrupted');
    await finish(replacement, 'failed', null, 'Gibson offline');
    assert.equal((await job()).retry_count, 1);
    await due();
    const retry = await claim(name, 'Burn');
    await execute({ ...retry, timeout_seconds: 0.001 });
    assert.equal((await history()).at(-1).status, 'timed_out');
    assert.equal((await job()).retry_count, 2);
  });

  await t.test('two polling loops execute a near-term timer once', async () => {
    await db.query("UPDATE scheduled_jobs SET cron = '0 0 1 1 *', next_run_at = date_trunc('milliseconds', NOW()) + INTERVAL '500 milliseconds'");
    const before = (await history()).length;
    const settings = Settings.parse({});
    const stops = [startWorker(settings), startWorker(settings)];
    try {
      for (let i = 0; i < 60; i++) {
        await sleep(50);
        const runs = await history();
        if (runs.length > before && runs.at(-1).status === 'completed') break;
      }
      const runs = await history();
      assert.equal(runs.length, before + 1);
      const run = runs.at(-1);
      assert.ok(run.started_at >= run.scheduled_for);
      assert.equal(run.status, 'completed');
      assert.equal(run.result.rollerblades_detected, false);
      assert.equal((await job()).retry_count, 0);
    } finally {
      await Promise.all(stops.map(stop => stop()));
    }
  });

  await t.test('manual run leaves the future cron occurrence unchanged', async () => {
    const before = await job();
    const manual = await claim(name, 'Zero Cool', true);
    assert.equal(await claim(name, 'Acid Burn', true), null);
    await finish(manual, 'completed');
    assert.equal((await job()).next_run_at, before.next_run_at);
    const last = (await history()).at(-1);
    assert.equal(last.manual, true);
    assert.equal(last.scheduled_for, last.started_at);
  });

  await t.test('exhausted retries return to the cron schedule', async () => {
    await due();
    await db.query('UPDATE scheduled_jobs SET retry_count = max_retries');
    await finish(await claim(name, 'Zero Cool'), 'failed', null, 'Out of cookies');
    const saved = await job();
    const last = (await history()).at(-1);
    assert.equal(saved.retry_count, 0);
    assert.equal(saved.next_run_at, nextRun(saved, last.finished_at).toISOString());
  });
});
