const db = require('../../database');
const { createLogger } = require('../../logger');
const { download } = require('./downloader');
const log = createLogger('YouTube', 'red');

const maxAttempts = 3;

// The scheduler lease is also the download's ownership token. A new run
// can recover a row left behind by a crashed or forcibly stopped thread.
/** @import { DownloadProfile, YouTubeBookmarkResponse } from './types' */
/** @typedef {Pick<YouTubeBookmarkResponse, 'video_id'|'download_profile'|'download_attempts'>} ClaimedBookmark */
/** @typedef {{lock_token: string, signal?: AbortSignal, parameters?: {profile?: DownloadProfile}}} DownloadContext */

/**
 * Recover expired claims and take the oldest eligible bookmark.
 * @param {string} token - Scheduler lease
 * @param {DownloadProfile} [profile] - Optional filter
 * @returns {Promise<ClaimedBookmark|undefined>}
 */
async function claimBookmark(token, profile) {
  await db.query(`
    UPDATE youtube_bookmarks SET download_token = NULL, updated_at = NOW(),
      download_error = 'Previous download interrupted',
      download_status = CASE WHEN download_attempts >= $2 THEN 'failed' ELSE 'pending' END
    WHERE download_status = 'downloading' AND download_token IS DISTINCT FROM $1
      AND EXISTS (SELECT FROM scheduled_jobs WHERE handler = 'youtube.process_downloads'
        AND lock_token = $1 AND locked_until > NOW())
      AND NOT EXISTS (SELECT FROM scheduled_jobs WHERE lock_token = download_token
        AND locked_until > NOW())
  `, [token, maxAttempts]);

  const { rows } = await db.query(`
    UPDATE youtube_bookmarks SET download_status = 'downloading', download_token = $1,
      download_attempts = download_attempts + 1, retry_at = NULL,
      download_error = NULL, updated_at = NOW()
    WHERE video_id = (
      SELECT video_id FROM youtube_bookmarks
      WHERE download_status = 'pending' AND (retry_at IS NULL OR retry_at <= NOW())
        AND ($2::text IS NULL OR download_profile = $2)
      ORDER BY bookmarked_at, video_id LIMIT 1 FOR UPDATE SKIP LOCKED
    ) AND EXISTS (SELECT FROM scheduled_jobs WHERE handler = 'youtube.process_downloads'
      AND lock_token = $1 AND locked_until > NOW())
    RETURNING video_id, download_profile, download_attempts
  `, [token, profile]);
  return rows[0];
}

/**
 * Process one bookmark under the scheduler lease.
 * @param {DownloadContext} context - Run settings
 * @param {typeof download} [fetchFile] - Download implementation
 * @returns {Promise<{processed: number, video_id?: string, download_profile?: DownloadProfile}>}
 */
async function processDownloads({ lock_token, signal, parameters = {} }, fetchFile = download) {
  signal?.throwIfAborted();
  const item = await claimBookmark(lock_token, parameters.profile);
  if (!item) return { processed: 0 };
  const { video_id, download_profile, download_attempts } = item;
  log.info('Downloading', download_profile, video_id);
  let file;
  try {
    file = await fetchFile(item, signal);
  } catch (error) {
    const retry = download_attempts < maxAttempts;
    await db.query(`
      UPDATE youtube_bookmarks SET download_status = $3, download_error = $4,
        retry_at = CASE WHEN $3 = 'pending' THEN NOW() + INTERVAL '5 minutes' END,
        download_token = NULL, updated_at = NOW()
      WHERE video_id = $1 AND download_token = $2
        AND EXISTS (SELECT FROM scheduled_jobs WHERE lock_token = $2 AND locked_until > NOW())
    `, [video_id, lock_token, retry ? 'pending' : 'failed', error.message.slice(0, 1000)]);
    throw error;
  }
  const saved = await db.query(`
    UPDATE youtube_bookmarks SET download_status = 'completed', downloaded_at = NOW(),
      file_path = $3, updated_at = NOW(), download_token = NULL
    WHERE video_id = $1 AND download_token = $2
      AND EXISTS (SELECT FROM scheduled_jobs WHERE lock_token = $2 AND locked_until > NOW())
  `, [video_id, lock_token, file]);
  if (!saved.rowCount) throw new Error('Lost download lease');
  log.success('Download completed:', video_id);
  return { processed: 1, video_id, download_profile };
}

module.exports = { processDownloads };
