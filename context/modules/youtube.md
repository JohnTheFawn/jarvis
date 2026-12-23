# YouTube bookmarks

The [browser userscript](../../modules/youtube/quick-bookmark.user.js) sends snake_case JSON with `GM_xmlhttpRequest` to `http://127.0.0.1:3000/api/youtube/bookmark`. Keep the script in sync with the API and bump its version when changing it. The installed browser copy must be updated separately.

The [library](../../public/youtube/index.html) uses the paginated `/api/youtube/library` and `/api/youtube/stats` routes. Keep the original array response for `GET /api/youtube/bookmarks`. The new management routes use the shared loopback and origin checks after the widget route. Keep status checks in SQL mutations so a worker cannot claim a bookmark between a check and an edit. Removing a bookmark never removes local files.

## POST /api/youtube/bookmark

Minimal example using synthetic data

```json
{
  "video_id": "ZeroCool404",
  "download_profile": "audio",
  "url": "https://www.youtube.com/watch?v=ZeroCool404",
  "title": "Zero Cool Bakes Cookies, Clears Cache, Loses Entire Batch",
  "bookmarked_at": "1995-09-15T13:37:00-04:00"
}
```

The five fields above are required. Optional fields include `original_url`, `description`, `upload_date`, `channel`, `thumbnail`, `duration` in seconds, `tags`, `category` and `playlist_id`. See [models.js](../../modules/youtube/models.js) for the exact schema.

The widget selects `audio` or `video` for a single video URL. Keep playlist context in metadata only. Each video ID has one profile, even if resubmitted with a different choice. Earlier bookmarks were assigned `video`. [config.js](../../modules/youtube/config.js) resolves `Music` and `Videos` under the local `YOUTUBE_DOWNLOAD_PATH` without writing files.

| Status | Meaning |
| --- | --- |
| 201 | Saved with download status `pending` |
| 400 | Malformed JSON or invalid bookmark |
| 409 | `BOOKMARK_ALREADY_EXISTS` leaves the existing row unchanged |
| 500 | Internal error |

## GET /api/youtube/bookmarks

Returns a JSON array in unspecified order, or `[]` if empty. [database.js](../../modules/youtube/database.js) reconstructs `channel` from its name, ID and URL columns. PostgreSQL stores tags as `TEXT[]`. Both fields can be null.

The response includes timestamps, download status, attempt count, retry time, final path and error details. Keep the internal download token out of API responses.

## Download recovery

`youtube.process_downloads` runs once a minute. Each invocation claims one pending row using the scheduler lease token. A replacement run recovers interrupted rows. The worker records the final path only after yt-dlp exits successfully and the expected nonempty file exists. A failed attempt returns to pending for a five-minute cooldown. Three unsuccessful attempts leave the record failed. Scheduler-level retries are disabled for this task.

The inactivity timer watches yt-dlp byte counts and polls matching output files for growth or modification every 30 seconds during quiet FFmpeg stages. Set `YOUTUBE_IDLE_TIMEOUT_SECONDS` in the local environment and restart to adjust it. The independent hard timeout defaults to 24 hours. After registration, change `scheduled_jobs.timeout_seconds` for this job directly because registration preserves existing configuration.

To retry a failed bookmark after correcting the underlying problem, substitute its ID below.

```sql
UPDATE youtube_bookmarks
SET download_status = 'pending', download_attempts = 0, download_error = NULL,
    retry_at = NULL, updated_at = NOW()
WHERE video_id = 'ZeroCool404' AND download_status = 'failed';
```
