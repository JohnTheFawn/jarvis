const db = require('../../database');

/** @import { YouTubeBookmark, YouTubeBookmarkResponse, YouTubeBookmarksResponse } from './types' */
/** @import { LibraryQuery, LibraryPage, LibraryStats, DownloadProfile } from './types' */
/** @typedef {Omit<YouTubeBookmarkResponse, 'channel'> & {
 *   channel_name: string|null, channel_id: string|null, channel_url: string|null, download_token: string|null
 * }} BookmarkRow */

/**
 * Insert a bookmark once.
 * @param {YouTubeBookmark} bookmark - Validated payload
 * @returns {Promise<boolean>} True for a new video.
 */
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

/**
 * Nest channel fields and omit the download token.
 * @param {BookmarkRow} row - Database record
 * @returns {YouTubeBookmarkResponse}
 */
function formatBookmark({ channel_name, channel_id, channel_url, download_token, ...bookmark }) {
  return {
    ...bookmark,
    channel: channel_name == null && channel_id == null && channel_url == null
      ? null
      : { name: channel_name, id: channel_id, url: channel_url },
  };
}

/**
 * List all bookmarks.
 * @returns {Promise<YouTubeBookmarksResponse>}
 */
async function getBookmarks() {
  const { rows } = await db.query('SELECT * FROM youtube_bookmarks');
  return rows.map(formatBookmark);
}

/**
 * Filter and page the library.
 * @param {LibraryQuery} query - Validated filters and ordering
 * @returns {Promise<LibraryPage>}
 */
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

/**
 * Count bookmarks by download state.
 * @returns {Promise<LibraryStats>}
 */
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

/**
 * Find a bookmark by video ID.
 * @param {string} id - Video ID
 * @returns {Promise<YouTubeBookmarkResponse|undefined>}
 */
async function getBookmark(id) {
  const { rows } = await db.query('SELECT * FROM youtube_bookmarks WHERE video_id = $1', [id]);
  return rows[0] && formatBookmark(rows[0]);
}

/**
 * Switch profiles before completion.
 * @param {string} id - Video ID
 * @param {DownloadProfile} profile
 * @returns {Promise<YouTubeBookmarkResponse|0>} Zero if unchanged by the query.
 */
async function changeProfile(id, profile) {
  const result = await db.query(`
    UPDATE youtube_bookmarks SET download_profile = $2, updated_at = NOW()
    WHERE video_id = $1 AND download_status IN ('pending','failed','skipped')
    RETURNING *
  `, [id, profile]);
  return result.rowCount && formatBookmark(result.rows[0]);
}

/**
 * Reset a failed download for retry.
 * @param {string} id - Video ID
 * @returns {Promise<YouTubeBookmarkResponse|0>} Zero if ineligible.
 */
async function retryBookmark(id) {
  const result = await db.query(`
    UPDATE youtube_bookmarks SET download_status = 'pending', download_error = NULL,
      retry_at = NULL, download_attempts = 0, updated_at = NOW()
    WHERE video_id = $1 AND download_status = 'failed' RETURNING *
  `, [id]);
  return result.rowCount && formatBookmark(result.rows[0]);
}

/**
 * Remove an inactive bookmark without deleting files.
 * @param {string} id - Video ID
 * @returns {Promise<number>} Rows removed.
 */
async function removeBookmark(id) {
  const result = await db.query(`
    DELETE FROM youtube_bookmarks WHERE video_id = $1 AND download_status <> 'downloading'
  `, [id]);
  return result.rowCount;
}

module.exports = { saveBookmark, getBookmarks, searchBookmarks, stats, getBookmark, changeProfile, retryBookmark, removeBookmark };
