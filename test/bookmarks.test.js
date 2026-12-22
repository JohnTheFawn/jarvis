const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');

test('bookmark storage and migrations', async t => {
  // Run a separate copy so even a broken migration cannot touch the real database.
  const root = fs.mkdtempSync(path.join(__dirname, '../.jarvis-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const item of ['index.js', 'logger.js', 'database', 'middleware', 'models', 'modules']) {
    fs.cpSync(path.join(__dirname, '..', item), path.join(root, item), { recursive: true });
  }
  const app = require(path.join(root, 'index.js'));
  const db = require(path.join(root, 'database'));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}/youtube/bookmark`;
    const list = async () => (await fetch(url + 's')).json();
    assert.deepEqual(await list(), []);
    const post = body => fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const bookmark = {
      video_id: 'ZeroCool404', title: 'Zero Cool Bakes Cookies, Clears Cache, Loses Entire Batch',
      url: 'https://www.youtube.com/watch?v=ZeroCool404',
      channel: { name: 'Hack the Pantry' }, tags: ['cookies', 'Zero Cool'],
      upload_date: '1995-09-15T06:37:00-07:00', bookmarked_at: '1995-09-15T17:37:00.133Z',
    };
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
    const read = () => db.prepare('SELECT * FROM youtube_bookmarks').get();
    const row = read();
    const { channel_name, channel_id, channel_url, tags, ...fields } = row;
    assert.deepEqual(await list(), [{
      ...fields, channel: { name: bookmark.channel.name, id: null, url: null }, tags: bookmark.tags,
    }]);
    assert.equal(row.upload_date, '1995-09-15T13:37:00.000Z');
    assert.equal(row.bookmarked_at, bookmark.bookmarked_at);
    assert.equal(row.download_status, 'pending');
    assert.equal(row.downloaded_at, null);
    assert.equal(row.channel_name, bookmark.channel.name);
    assert.deepEqual(JSON.parse(row.tags), bookmark.tags);
    db.exec("UPDATE youtube_bookmarks SET download_status = 'completed'");
    const before = read();
    const duplicate = await post({ ...bookmark, title: 'Crash Override Claims It Was His Recipe' });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error, 'BOOKMARK_ALREADY_EXISTS');
    assert.deepEqual(read(), before);
    db.exec('UPDATE youtube_bookmarks SET duration = -1');
    const invalidResponse = await fetch(url + 's');
    assert.equal(invalidResponse.status, 500);
    assert.deepEqual(await invalidResponse.json(), { error: 'INTERNAL_SERVER_ERROR' });
    db.exec('UPDATE youtube_bookmarks SET duration = NULL');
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

    const migrate = require(path.join(root, 'database/migrate'));
    migrate();
    fs.writeFileSync(path.join(root, 'database/migrations/9999999999_fail.sql'),
      'CREATE TABLE partial (id INTEGER); INVALID SQL;');
    assert.throws(migrate, /syntax error/);
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name = 'partial'").get(), undefined);
    assert.equal(db.prepare('SELECT count(*) AS n FROM schema_migrations').get().n, 1);
  } finally {
    server.close();
    db.close();
  }
  const reopened = new DatabaseSync(path.join(root, 'data/jarvis.db'));
  try {
    const stored = reopened.prepare('SELECT title FROM youtube_bookmarks WHERE video_id = ?').get('ZeroCool404');
    assert.equal(stored.title, 'Zero Cool Bakes Cookies, Clears Cache, Loses Entire Batch');
  } finally {
    reopened.close();
  }
});
