const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');
const db = require('../database');
const migrate = require('../database/migrate');
const { upcoming, claim, finish } = require('../scheduler/database');
const app = require('../index');

test('dashboard API and existing schedule upgrade', async t => {
  if (!process.env.PGDATABASE) return t.skip('Set PGDATABASE for PostgreSQL tests');
  const schema = 'jarvis_test_' + randomUUID().replaceAll('-', '');
  db.options.options += ' -c search_path=' + schema;
  await db.query(`CREATE SCHEMA ${schema}`);
  t.after(async () => {
    try { await db.query(`DROP SCHEMA ${schema} CASCADE`); }
    finally { await db.end(); }
  });

  const original = '1797976388_create_scheduler.sql';
  await db.query(fs.readFileSync(path.join(__dirname, '../database/migrations', original), 'utf8'));
  await db.query(`
    CREATE TABLE schema_migrations (filename TEXT PRIMARY KEY, applied_at TIMESTAMPTZ DEFAULT NOW());
    INSERT INTO schema_migrations (filename) VALUES ('1797976388_create_scheduler.sql');
    INSERT INTO scheduled_jobs (name, description, enabled, cron, timezone,
      next_run_at, timeout_seconds, max_retries, retry_delay_seconds)
    VALUES ('gibson.check_integrity', 'Custom Gibson', FALSE, '37 13 * * *', 'UTC',
      '1995-09-15T13:37:00Z', 42, 1, 5);
    INSERT INTO scheduled_job_runs (job_id, worker_id, lock_token, scheduled_for, status, finished_at)
    VALUES (1, 'Acid Burn', gen_random_uuid(), NOW(), 'failed', NOW());
  `);
  await migrate();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base);
  assert.equal(page.url, base + '/scheduler/');
  assert.match(await page.text(), /<h1>Scheduler<\/h1>/);
  const assets = [
    'scheduler/scheduler.js', 'scheduler/scheduler.css', 'scheduler/skyline.svg',
    'youtube/', 'youtube/youtube.js', 'youtube/youtube.css', 'youtube/waveform.svg',
    'js/common.js', 'css/dashboard.css', 'css/common.css', 'mark.svg',
  ];
  for (const asset of assets) {
    const response = await fetch(base + '/' + asset);
    assert.equal(response.status, 200, asset);
    assert.ok((await response.text()).length > 0);
  }
  /**
   * Send a scheduler request and verify its response.
   * @param {string} route - Endpoint suffix
   * @param {string} [method] - HTTP verb
   * @param {object} [body] - JSON payload
   * @param {number} [expected=200] - Expected status
   * @param {object} [headers] - Extra headers
   * @returns {Promise<any>} Parsed JSON.
   */
  const request = async (route, method = 'GET', body, expected = 200, headers = {}) => {
    const response = await fetch(base + '/api/scheduler' + route, {
      method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
    });
    const json = await response.json();
    assert.equal(response.status, expected, JSON.stringify(json));
    assert.ok(!JSON.stringify(json).includes('"lock_token":'));
    return json;
  };

  assert.equal((await fetch(base + '/youtube/bookmarks')).status, 404);
  const jobs = await request('/jobs');
  assert.equal(jobs.length, 2);
  const old = jobs.find(job => job.id === 1);
  assert.equal(old.state, 'disabled');
  assert.equal(old.handler, 'gibson.check_integrity');
  assert.equal(old.timeout_seconds, 42);
  assert.equal(old.next_run_at, '1995-09-15T13:37:00.000Z');
  assert.equal(old.last_status, 'failed');
  assert.equal((await request('/stats')).failed_24h, 1);
  const definitions = await request('/handlers');
  assert.equal(definitions.length, 2);
  assert.deepEqual(definitions.find(d => d.name === 'youtube.process_downloads').parameters.properties.profile.enum, ['audio', 'video']);
  const timing = { cron: '*/5 * * * *', timezone: 'America/New_York' };
  const preview = await request('/preview', 'POST', timing);
  assert.match(preview.cron_description, /5 minutes/);
  assert.equal(preview.occurrences.length, 5);
  await request('/preview', 'POST', { ...timing, cron: '88 * * * *' }, 400);
  await request('/preview', 'POST', { ...timing, timezone: 'Gibson' }, 400);

  const spec = { name: 'Second Gibson', handler: old.handler, ...timing };
  await request('/jobs', 'POST', spec, 403, { Origin: 'https://example.org' });
  await request('/jobs', 'POST', { ...spec, handler: 'unknown' }, 400);
  await request('/jobs', 'POST', { ...spec, parameters: { command: 'no' } }, 400);
  await request('/jobs', 'POST', { ...spec, handler: 'youtube.process_downloads', parameters: { profile: 'playlist' } }, 400);
  const created = await request('/jobs', 'POST', spec, 201);
  await request('/jobs', 'POST', spec, 409);
  const route = '/jobs/' + created.id;
  assert.equal((await request(route)).occurrences.length, 5);
  await request(route, 'PATCH', { lock_token: 'no' }, 400);
  await request(route, 'PATCH', { cron: '99 99 * * *' }, 400);
  const edited = await request(route, 'PATCH', { name: 'Crash Override', cron: '* * * * *' });
  assert.equal(edited.name, 'Crash Override');
  assert.equal(edited.description, created.description);
  assert.equal((await request(route + '/disable', 'POST')).enabled, false);
  await request(route + '/run', 'POST', {}, 409);
  await request(route + '/enable', 'POST');
  assert.ok((await upcoming([old.handler], 60)).some(row => row.name === edited.name));
  const active = await claim(created.id, 'Cereal Killer', true);
  assert.equal((await request(route)).state, 'running');
  await request(route, 'PATCH', { cron: '0 2 * * *' }, 409);
  await request(route + '/run', 'POST', {}, 409);
  assert.equal((await request(route + '/disable', 'POST')).enabled, false);
  await finish(active, 'completed');
  assert.equal((await request(route)).state, 'disabled');
  const changed = await request(route, 'PATCH', { cron: '0 2 * * *', timezone: 'UTC' });
  assert.ok(changed.next_run_at.endsWith('T02:00:00.000Z'));
  await request(route + '/enable', 'POST');
  const { run_id } = await request(route + '/run', 'POST', {}, 202);
  let run;
  for (let i = 0; i < 60; i++) {
    run = await request('/runs/' + run_id);
    if (run.status !== 'running') break;
    await sleep(50);
  }
  assert.equal(run.status, 'completed');
  assert.equal(run.result.rollerblades_detected, false);
  assert.equal(run.manual, true);
  assert.equal((await request(route + '/runs?status=completed&manual=true')).items.length, 2);
  assert.equal((await request('/runs?limit=1')).has_more, true);
  assert.equal((await request('/runs?limit=1&offset=2')).items[0].job_id, old.id);
  await request('/runs?limit=999', 'GET', undefined, 400);
  await request('/jobs/99999', 'GET', undefined, 404);
  await migrate();
  assert.equal((await request('/jobs')).length, 3);
});
