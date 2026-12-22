const db = require('../../database');

async function saveBookmark(bookmark) {
  const result = await db.query(`
    INSERT INTO youtube_bookmarks (
      video_id, url, original_url, title, description, upload_date,
      channel_name, channel_id, channel_url, thumbnail, duration,
      tags, category, playlist_id, bookmarked_at, download_profile
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16
    ) ON CONFLICT(video_id) DO NOTHING
  `, [
    bookmark.video_id, bookmark.url, bookmark.original_url, bookmark.title,
    bookmark.description, bookmark.upload_date, bookmark.channel?.name,
    bookmark.channel?.id, bookmark.channel?.url, bookmark.thumbnail,
    bookmark.duration, bookmark.tags, bookmark.category, bookmark.playlist_id,
    bookmark.bookmarked_at, bookmark.download_profile,
  ]);
  return result.rowCount === 1;
}

async function getBookmarks() {
  const { rows } = await db.query('SELECT * FROM youtube_bookmarks');
  return rows.map(({ channel_name, channel_id, channel_url, download_token, ...bookmark }) => ({
    ...bookmark,
    channel: channel_name == null && channel_id == null && channel_url == null
      ? null
      : { name: channel_name, id: channel_id, url: channel_url },
  }));
}

module.exports = { saveBookmark, getBookmarks };
