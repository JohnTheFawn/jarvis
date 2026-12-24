const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const db = require('../database');
const migrate = require('../database/migrate');
const { claim, finish } = require('../scheduler/database');
const { commandFor, runCommand } = require('../modules/youtube/downloader');
const { processDownloads } = require('../modules/youtube/tasks');

const id = 'ZeroCool404';
const name = 'youtube.process_downloads';

test('profiles use a canonical URL and keep playlists out of the command', () => {
  process.env.YOUTUBE_DOWNLOAD_PATH = os.tmpdir();
  for (const profile of ['video', 'audio']) {
    const { args, directory } = commandFor({ video_id: id, download_profile: profile, url: 'file:///ignored' });
    assert.equal(args.at(-1), 'https://www.youtube.com/watch?v=' + id);
    assert.ok(args.includes('--no-playlist'));
    assert.ok(args.includes('after_move:filepath'));
    assert.equal(args.includes('-x'), profile === 'audio');
    assert.equal(args.includes('mkv'), profile === 'video');
    assert.equal(path.basename(directory), profile === 'video' ? 'Videos' : 'Music');
  }
  assert.throws(() => commandFor({ video_id: '--help', download_profile: 'video' }));
});

test('inactivity timeout tolerates advancing bytes and silent file growth, then stops a stall', async t => {
  process.env.YOUTUBE_IDLE_TIMEOUT_SECONDS = '1';
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  /**
   * Run a simulated downloader.
   * @param {string} script - Node source
   */
  const run = script => runCommand({
    executable: process.execPath, args: ['-e', script, path.join(directory, '[' + id + '].part')],
    directory, id,
  }, AbortSignal.timeout(10000));
  await Promise.all([
    assert.rejects(run("setInterval(() => console.log('jarvis-bytes=1'), 100)"), /No download or FFmpeg progress/),
    run(`
      let bytes = 0;
      const tick = setInterval(() => {
        if (++bytes <= 7) console.log('jarvis-bytes=' + bytes);
        else require('node:fs').appendFileSync(process.argv[1], 'cookie');
        if (bytes === 16) { clearInterval(tick); console.log('done'); }
      }, 200);
    `).then(output => assert.equal(output, 'done')),
  ]);
});

test('downloads retry per bookmark, recover interruptions and fence stale owners', async t => {
  if (!process.env.PGDATABASE) return t.skip('Set PGDATABASE for PostgreSQL tests');
  const schema = 'jarvis_test_' + randomUUID().replaceAll('-', '');
  db.options.options += ' -c search_path=' + schema;
  await db.query(`CREATE SCHEMA ${schema}`);
  t.after(async () => {
    try { await db.query(`DROP SCHEMA ${schema} CASCADE`); }
    finally { await db.end(); }
  });
  await migrate();
  /** Claim the test job manually. */
  const take = () => claim(name, 'Crash Override', true);
  /** Read the stored download state. */
  const read = async () => (await db.query('SELECT * FROM youtube_bookmarks')).rows[0];
  await db.query(`INSERT INTO youtube_bookmarks (video_id, title, url, download_profile, bookmarked_at)
    VALUES ($1, 'Hack the Pantry', 'https://www.youtube.com/watch?v=ZeroCool404', 'audio', NOW())`, [id]);
  await db.query("UPDATE scheduled_jobs SET name = 'Gibson videos', parameters = '{\"profile\":\"video\"}' WHERE handler = $1", [name]);
  const videos = await claim('Gibson videos', 'Acid Burn', true);
  assert.equal((await processDownloads(videos, assert.fail)).processed, 0);
  await finish(videos, 'completed');
  await db.query("UPDATE scheduled_jobs SET name = $1, parameters = '{\"profile\":\"audio\"}' WHERE handler = $1", [name]);
  const first = await take();
  await assert.rejects(processDownloads(first, async () => { throw new Error('offline'); }), /offline/);
  const row = await read();
  assert.equal(row.download_status, 'pending');
  assert.equal(row.download_error, 'offline');
  assert.ok(row.retry_at > row.updated_at);
  assert.equal((await processDownloads(first, assert.fail)).processed, 0);
  await finish(first, 'failed');
  await db.query('UPDATE youtube_bookmarks SET retry_at = NULL');
  const old = await take();
  await assert.rejects(processDownloads(old, async () => {
    await db.query("UPDATE scheduled_jobs SET locked_until = NOW() - INTERVAL '1 minute' WHERE name = $1", [name]);
    const replacement = await take();
    const result = await processDownloads(replacement, async () => 'cookies.opus');
    assert.equal(result.processed, 1);
    await finish(replacement, 'completed');
    return 'stale.opus';
  }), /Lost download lease/);
  const saved = await read();
  assert.equal(saved.download_status, 'completed');
  assert.equal(saved.file_path, 'cookies.opus');
  assert.equal(saved.download_attempts, 3);
  assert.ok(saved.downloaded_at);
  assert.equal(saved.download_token, null);
  await db.query("UPDATE youtube_bookmarks SET download_status='pending', download_attempts=2");
  const last = await take();
  await assert.rejects(processDownloads(last, async () => { throw new Error('offline'); }), /offline/);
  assert.equal((await read()).download_status, 'failed');
});
