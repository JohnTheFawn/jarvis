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

function formatBookmark({ channel_name, channel_id, channel_url, download_token, ...bookmark }) {
  return {
    ...bookmark,
    channel: channel_name == null && channel_id == null && channel_url == null
      ? null
      : { name: channel_name, id: channel_id, url: channel_url },
  };
}

async function getBookmarks() {
  const { rows } = await db.query('SELECT * FROM youtube_bookmarks');
  return rows.map(formatBookmark);
}

async function searchBookmarks({ q, status, profile, sort, direction, limit, offset }) {
  const where = `WHERE ($1::text IS NULL OR download_status = $1)
    AND ($2::text IS NULL OR download_profile = $2)
    AND ($3::text IS NULL OR strpos(lower(title), lower($3)) > 0
      OR strpos(lower(channel_name), lower($3)) > 0 OR strpos(lower(video_id), lower($3)) > 0)`;
  const params = [status, profile, q];
  // Both ORDER BY tokens come from closed Zod enums.
  const { rows } = await db.query(`
    SELECT *, count(*) OVER()::int AS matches FROM youtube_bookmarks ${where}
    ORDER BY ${sort} ${direction} NULLS LAST, video_id
    LIMIT $4 OFFSET $5
  `, [...params, limit, offset]);
  let total = rows[0]?.matches ?? 0;
  if (!rows.length && offset) {
    const count = await db.query(`SELECT count(*)::int AS total FROM youtube_bookmarks ${where}`, params);
    total = count.rows[0].total;
  }
  return { total, items: rows.map(formatBookmark) };
}

async function stats() {
  const { rows } = await db.query(`
    SELECT count(*)::int AS total,
      count(*) FILTER (WHERE download_status = 'pending')::int AS pending,
      count(*) FILTER (WHERE download_status = 'downloading')::int AS downloading,
      count(*) FILTER (WHERE download_status = 'completed')::int AS completed,
      count(*) FILTER (WHERE download_status = 'failed')::int AS failed
    FROM youtube_bookmarks
  `);
  return rows[0];
}

async function getBookmark(id) {
  const { rows } = await db.query('SELECT * FROM youtube_bookmarks WHERE video_id = $1', [id]);
  return rows[0] && formatBookmark(rows[0]);
}

async function changeProfile(id, profile) {
  const result = await db.query(`
    UPDATE youtube_bookmarks SET download_profile = $2, updated_at = NOW()
    WHERE video_id = $1 AND download_status IN ('pending','failed','skipped')
    RETURNING *
  `, [id, profile]);
  return result.rowCount && formatBookmark(result.rows[0]);
}

async function retryBookmark(id) {
  const result = await db.query(`
    UPDATE youtube_bookmarks SET download_status = 'pending', download_error = NULL,
      retry_at = NULL, download_attempts = 0, updated_at = NOW()
    WHERE video_id = $1 AND download_status = 'failed' RETURNING *
  `, [id]);
  return result.rowCount && formatBookmark(result.rows[0]);
}

async function removeBookmark(id) {
  const result = await db.query(`
    DELETE FROM youtube_bookmarks WHERE video_id = $1 AND download_status <> 'downloading'
  `, [id]);
  return result.rowCount;
}

module.exports = { saveBookmark, getBookmarks, searchBookmarks, stats, getBookmark, changeProfile, retryBookmark, removeBookmark };
