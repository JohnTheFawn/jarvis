const db = require('../../database');

const insert = db.prepare(`
  INSERT INTO youtube_bookmarks (
    video_id, url, original_url, title, description, upload_date,
    channel_name, channel_id, channel_url, thumbnail, duration,
    tags, category, playlist_id, bookmarked_at, created_at, updated_at
  ) VALUES (
    $video_id, $url, $original_url, $title, $description, $upload_date,
    $channel_name, $channel_id, $channel_url, $thumbnail, $duration,
    $tags, $category, $playlist_id, $bookmarked_at, $now, $now
  ) ON CONFLICT(video_id) DO NOTHING
`);

function saveBookmark(bookmark) {
  const result = insert.run({
    video_id: bookmark.video_id,
    url: bookmark.url,
    original_url: bookmark.original_url ?? null,
    title: bookmark.title,
    description: bookmark.description ?? null,
    upload_date: bookmark.upload_date,
    channel_name: bookmark.channel?.name ?? null,
    channel_id: bookmark.channel?.id ?? null,
    channel_url: bookmark.channel?.url ?? null,
    thumbnail: bookmark.thumbnail ?? null,
    duration: bookmark.duration ?? null,
    tags: bookmark.tags == null ? null : JSON.stringify(bookmark.tags),
    category: bookmark.category ?? null,
    playlist_id: bookmark.playlist_id ?? null,
    bookmarked_at: bookmark.bookmarked_at,
    now: new Date().toISOString(),
  });
  return result.changes === 1;
}

function getBookmarks() {
  const rows = db.prepare('SELECT * FROM youtube_bookmarks').all();
  return rows.map(({ channel_name, channel_id, channel_url, tags, ...bookmark }) => ({
    ...bookmark,
    channel: channel_name == null && channel_id == null && channel_url == null
      ? null
      : { name: channel_name, id: channel_id, url: channel_url },
    tags: tags == null ? null : JSON.parse(tags),
  }));
}

module.exports = { saveBookmark, getBookmarks };
