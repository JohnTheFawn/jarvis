const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { once } = require('node:events');
const { randomUUID } = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const db = require('../database');
const migrate = require('../database/migrate');
const { readBookmarks, importBookmarks } = require('../database/import-sqlite');
const { YouTubeBookmark } = require('../modules/youtube/models');

const bookmark = {
  video_id: 'ZeroCool404', title: 'Zero Cool Bakes Cookies, Clears Cache, Loses Entire Batch',
  url: 'https://www.youtube.com/watch?v=ZeroCool404',
  channel: { name: 'Hack the Pantry' }, tags: ['cookies', 'Zero Cool'],
  upload_date: '1995-09-15T06:37:00-07:00', bookmarked_at: '1995-09-15T17:37:00.133Z',
};

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'legacy.db');
  const sqlite = new DatabaseSync(file);
  try {
    sqlite.exec(fs.readFileSync(path.join(__dirname, '../database/migrations/1797969448_create_youtube_bookmarks.sql'), 'utf8'));
    sqlite.prepare(`INSERT INTO youtube_bookmarks
      (video_id, url, title, tags, bookmarked_at, created_at, updated_at, download_status)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'completed')`).run(
      'GibsonCrash', 'https://example.com/gibson', 'The Gibson Needs a Reboot',
      JSON.stringify(bookmark.tags), bookmark.bookmarked_at, bookmark.bookmarked_at, bookmark.bookmarked_at
    );
  } finally {
    sqlite.close();
  }
  return file;
}

test('SQLite reader preserves download metadata and decodes tags', t => {
  const [row] = readBookmarks(fixture(t));
  assert.equal(row.download_status, 'completed');
  assert.deepEqual(row.tags, bookmark.tags);
  assert.equal(row.created_at, bookmark.bookmarked_at);
});

test('widget timestamps normalize to UTC and require an offset', () => {
  assert.equal(YouTubeBookmark.parse(bookmark).upload_date, '1995-09-15T13:37:00.000Z');
  assert.equal(YouTubeBookmark.safeParse({ ...bookmark, upload_date: '1995-09-15T12:00:00' }).success, false);
});

test('PostgreSQL bookmark API, migrations and import', async t => {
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
    const url = `http://127.0.0.1:${server.address().port}/youtube/bookmark`;
    const list = async () => (await fetch(url + 's')).json();
    assert.deepEqual(await list(), []);
    const post = body => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });

    const legacy = await post({
      videoId: bookmark.video_id, bookmarkedAt: bookmark.bookmarked_at,
      title: bookmark.title, url: bookmark.url,
    });
    assert.equal(legacy.status, 400);
    for (const upload_date of ['1995-02-30T12:00:00Z', '1995-09-15T12:00:00']) {
      assert.equal((await post({ ...bookmark, upload_date })).status, 400);
    }
    const invalid = await post({ ...bookmark, channel: { url: 'bad' }, duration: -1 });
    assert.equal(invalid.status, 400);
    const { error, issues } = await invalid.json();
    assert.equal(error, 'INVALID_BOOKMARK');
    assert.deepEqual(issues.map(issue => issue.path), [['channel', 'url'], ['duration']]);
    assert.equal((await post(bookmark)).status, 201);
    const read = async () => (await db.query('SELECT * FROM youtube_bookmarks')).rows[0];
    const row = await read();
    const { channel_name, channel_id, channel_url, tags, ...fields } = row;
    assert.deepEqual(await list(), [{
      ...fields, channel: { name: bookmark.channel.name, id: null, url: null }, tags: bookmark.tags,
    }]);
    assert.equal(row.upload_date, '1995-09-15T13:37:00.000Z');
    assert.equal(row.bookmarked_at, bookmark.bookmarked_at);
    assert.equal(row.download_status, 'pending');
    assert.equal(row.downloaded_at, null);
    assert.equal(row.channel_name, bookmark.channel.name);
    assert.deepEqual(row.tags, bookmark.tags);
    await db.query("UPDATE youtube_bookmarks SET download_status = 'completed'");
    const before = await read();
    const duplicate = await post({ ...bookmark, title: 'Crash Override Claims It Was His Recipe' });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error, 'BOOKMARK_ALREADY_EXISTS');
    assert.deepEqual(await read(), before);
    await db.query('UPDATE youtube_bookmarks SET duration = -1');
    const invalidResponse = await fetch(url + 's');
    assert.equal(invalidResponse.status, 500);
    assert.deepEqual(await invalidResponse.json(), { error: 'INTERNAL_SERVER_ERROR' });
    await db.query('UPDATE youtube_bookmarks SET duration = NULL');
    const second = {
      video_id: 'AcidBurn404', title: 'Acid Burn Explains Why the Toaster Needs a Firewall',
      url: 'https://www.youtube.com/watch?v=AcidBurn404',
      bookmarked_at: '1995-12-01T13:37:00-05:00', playlist_id: 'HackThePantry',
    };
    assert.equal((await post(second)).status, 201);
    const saved = (await list()).find(item => item.video_id === second.video_id);
    assert.equal(saved.bookmarked_at, '1995-12-01T18:37:00.000Z');
    assert.equal(saved.playlist_id, second.playlist_id);
    assert.equal(saved.channel, null);
    assert.equal(saved.tags, null);

    await migrate();
    const file = fixture(t);
    const root = path.dirname(file);
    fs.writeFileSync(path.join(root, '9999999999_fail.sql'),
      'CREATE TABLE partial (id INTEGER); SELECT 1 / 0;');
    await assert.rejects(migrate(root), /division by zero/);
    assert.equal((await db.query("SELECT to_regclass('partial') AS name")).rows[0].name, null);
    const migrations = fs.readdirSync(path.join(__dirname, '../database/migrations')).filter(f => f.endsWith('.sql'));
    assert.equal((await db.query('SELECT * FROM schema_migrations')).rowCount, migrations.length);
    assert.deepEqual(await importBookmarks(file), { inserted: 1, skipped: 0 });
    assert.deepEqual(await importBookmarks(file), { inserted: 0, skipped: 1 });
    const imported = (await list()).find(item => item.video_id === 'GibsonCrash');
    assert.equal(imported.download_status, 'completed');
    assert.deepEqual(imported.tags, bookmark.tags);
  } finally {
    server.close();
  }
});
