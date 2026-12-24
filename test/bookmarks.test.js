const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const db = require('../database');
const migrate = require('../database/migrate');
const { YouTubeBookmark } = require('../modules/youtube/models');
const { downloadDirectory } = require('../modules/youtube/config');

const bookmark = {
  video_id: 'ZeroCool404', title: 'Zero Cool Bakes Cookies, Clears Cache, Loses Entire Batch',
  url: 'https://www.youtube.com/watch?v=ZeroCool404',
  download_profile: 'audio',
  channel: { name: 'Hack the Pantry' }, tags: ['cookies', 'Zero Cool'],
  upload_date: '1995-09-15T06:37:00-07:00', bookmarked_at: '1995-09-15T17:37:00.133Z',
};

test('download profiles resolve under the configured root without creating folders', () => {
  const root = path.resolve('Hack the Pantry');
  assert.equal(downloadDirectory('audio', root), path.join(root, 'Music'));
  assert.equal(downloadDirectory('video', root), path.join(root, 'Videos'));
  assert.throws(() => downloadDirectory('playlist', root));
});

test('widget timestamps normalize to UTC and require an offset', () => {
  assert.equal(YouTubeBookmark.parse(bookmark).upload_date, '1995-09-15T13:37:00.000Z');
  assert.equal(YouTubeBookmark.safeParse({ ...bookmark, upload_date: '1995-09-15T12:00:00' }).success, false);
});

test('PostgreSQL bookmark API and migrations', async t => {
  if (!process.env.PGDATABASE) return t.skip('Set PGDATABASE in .env to run PostgreSQL integration tests');
  const schema = 'jarvis_test_' + randomUUID().replaceAll('-', '');
  // Set the search path for every connection before opening the pool.
  db.options.options += ' -c search_path=' + schema;
  t.after(async () => {
    try {
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    } finally {
      await db.end();
    }
  });
  await db.query(`CREATE SCHEMA ${schema}`);
  await migrate();
  const app = require('../index');
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/api/youtube/bookmark`;
    /**
     * Fetch all test bookmarks.
     * @returns {Promise<import('../modules/youtube/types').YouTubeBookmarksResponse>}
     */
    const list = async () => (await fetch(url + 's')).json();
    assert.deepEqual(await list(), []);
    /**
     * Submit a test payload.
     * @param {object} body - Candidate bookmark
     * @returns {Promise<Response>}
     */
    const post = body => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });

    const legacy = await post({
      videoId: bookmark.video_id, bookmarkedAt: bookmark.bookmarked_at,
      title: bookmark.title, url: bookmark.url,
    });
    assert.equal(legacy.status, 400);
    for (const download_profile of [undefined, null, 'playlist']) {
      assert.equal((await post({ ...bookmark, download_profile })).status, 400);
    }
    assert.equal((await post({ ...bookmark, url: 'https://www.youtube.com/playlist?list=Gibson' })).status, 400);
    assert.equal((await post({ ...bookmark, url: 'invalid' })).status, 400);
    for (const upload_date of ['1995-02-30T12:00:00Z', '1995-09-15T12:00:00']) {
      assert.equal((await post({ ...bookmark, upload_date })).status, 400);
    }
    const invalid = await post({ ...bookmark, channel: { url: 'bad' }, duration: -1 });
    assert.equal(invalid.status, 400);
    const { error, issues } = await invalid.json();
    assert.equal(error, 'INVALID_BOOKMARK');
    assert.deepEqual(issues.map(issue => issue.path), [['channel', 'url'], ['duration']]);
    assert.equal((await post(bookmark)).status, 201);
    /** Read the first stored bookmark. */
    const read = async () => (await db.query('SELECT * FROM youtube_bookmarks')).rows[0];
    const row = await read();
    const { channel_name, channel_id, channel_url, tags, download_token, ...fields } = row;
    assert.deepEqual(await list(), [{
      ...fields, channel: { name: bookmark.channel.name, id: null, url: null }, tags: bookmark.tags,
    }]);
    assert.equal(row.upload_date, '1995-09-15T13:37:00.000Z');
    assert.equal(row.bookmarked_at, bookmark.bookmarked_at);
    assert.equal(row.download_status, 'pending');
    assert.equal(row.download_profile, 'audio');
    assert.equal(row.downloaded_at, null);
    assert.equal(row.channel_name, bookmark.channel.name);
    assert.deepEqual(row.tags, bookmark.tags);
    await db.query("UPDATE youtube_bookmarks SET download_status = 'completed'");
    const before = await read();
    const duplicate = await post({ ...bookmark, download_profile: 'video', title: 'Crash Override Claims It Was His Recipe' });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error, 'BOOKMARK_ALREADY_EXISTS');
    assert.deepEqual(await read(), before);
    await db.query('UPDATE youtube_bookmarks SET duration = -1');
    const invalidResponse = await fetch(url + 's');
    assert.equal(invalidResponse.status, 500);
    assert.deepEqual(await invalidResponse.json(), { error: 'INTERNAL_SERVER_ERROR' });
    await db.query('UPDATE youtube_bookmarks SET duration = NULL');
    const second = {
      download_profile: 'video',
      video_id: 'AcidBurn404', title: 'Acid Burn Explains Why the Toaster Needs a Firewall',
      url: 'https://www.youtube.com/watch?v=AcidBurn404',
      bookmarked_at: '1995-12-01T13:37:00-05:00', playlist_id: 'HackThePantry',
    };
    assert.equal((await post(second)).status, 201);
    const saved = (await list()).find(item => item.video_id === second.video_id);
    assert.equal(saved.bookmarked_at, '1995-12-01T18:37:00.000Z');
    assert.equal(saved.playlist_id, second.playlist_id);
    assert.equal(saved.download_profile, 'video');
    assert.equal(saved.channel, null);
    assert.equal(saved.tags, null);

    const api = url.slice(0, -'bookmark'.length);
    const item = url + 's/' + second.video_id;
    /**
     * Fetch a library page.
     * @param {string} query - Query string
     * @returns {Promise<import('../modules/youtube/types').LibraryPage>}
     */
    const page = async query => (await fetch(api + 'library?' + query)).json();
    assert.deepEqual(await page('limit=1'), { total: 2, items: [saved] });
    assert.equal((await page('offset=1&limit=1')).items[0].video_id, bookmark.video_id);
    assert.equal((await page('offset=2')).total, 2);
    assert.equal((await page('q=PANTRY&status=completed&profile=audio')).total, 1);
    assert.equal((await page('q=toaster&profile=audio')).total, 0);
    assert.equal((await page('q=acidburn404')).total, 1);
    assert.equal((await page('sort=title&direction=asc')).items[0].video_id, second.video_id);
    assert.equal((await fetch(api + 'library?sort=invalid')).status, 400);
    assert.deepEqual(await (await fetch(api + 'stats')).json(),
      { total: 2, pending: 1, downloading: 0, failed: 0, completed: 1 });
    assert.deepEqual(await (await fetch(item)).json(), saved);
    /**
     * Request a profile change.
     * @param {string} download_profile - Candidate profile
     * @returns {Promise<Response>}
     */
    const patch = download_profile => fetch(item, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ download_profile }),
    });
    /**
     * Retry the test bookmark.
     * @returns {Promise<Response>}
     */
    const retry = () => fetch(item + '/retry', { method: 'POST' });
    /**
     * Delete the test bookmark.
     * @returns {Promise<Response>}
     */
    const remove = () => fetch(item, { method: 'DELETE' });
    assert.equal((await patch('playlist')).status, 400);
    assert.equal((await (await patch('audio')).json()).download_profile, 'audio');
    assert.equal((await retry()).status, 409);
    assert.equal((await fetch(item, { method: 'DELETE', headers: { Origin: 'https://example.org' } })).status, 403);
    /**
     * Simulate a download state.
     * @param {string} status - Fixture status
     */
    const setStatus = status => db.query(`
      UPDATE youtube_bookmarks SET download_status=$1, download_attempts=3,
        download_error='The Gibson ate the cookies', retry_at=NOW() WHERE video_id=$2
    `, [status, second.video_id]);
    await setStatus('downloading');
    assert.equal((await remove()).status, 409);
    assert.equal((await patch('video')).status, 409);
    await setStatus('completed');
    assert.equal((await patch('video')).status, 409);
    await setStatus('failed');
    const queued = await (await retry()).json();
    assert.equal(queued.download_status, 'pending');
    assert.equal(queued.download_attempts, 0);
    assert.equal(queued.download_error, null);
    assert.equal(queued.retry_at, null);
    assert.equal((await remove()).status, 204);
    assert.equal((await remove()).status, 404);
    assert.equal((await fetch(item)).status, 404);

    await migrate();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.writeFileSync(path.join(root, '9999999999_fail.sql'),
      'CREATE TABLE partial (id INTEGER); SELECT 1 / 0;');
    await assert.rejects(migrate(root), /division by zero/);
    assert.equal((await db.query("SELECT to_regclass('partial') AS name")).rows[0].name, null);
    const migrations = fs.readdirSync(path.join(__dirname, '../database/migrations')).filter(f => f.endsWith('.sql'));
    assert.equal((await db.query('SELECT * FROM schema_migrations')).rowCount, migrations.length);
  } finally {
    server.close();
  }
});
