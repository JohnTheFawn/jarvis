# YouTube bookmarks

The external browser userscript sends JSON with `GM_xmlhttpRequest` to `http://127.0.0.1:3000/youtube/bookmark`. The user maintains the widget separately. It must send snake_case properties.

## POST /youtube/bookmark

Minimal example using synthetic data

```json
{
  "video_id": "ZeroCool404",
  "url": "https://www.youtube.com/watch?v=ZeroCool404",
  "title": "Zero Cool Bakes Cookies, Clears Cache, Loses Entire Batch",
  "bookmarked_at": "1995-09-15T13:37:00-04:00"
}
```

The four fields above are required. Optional fields include `original_url`, `description`, `upload_date`, `channel`, `thumbnail`, `duration` in seconds, `tags`, `category` and `playlist_id`. See [models.js](../../modules/youtube/models.js) for the exact schema.

| Status | Meaning |
| --- | --- |
| 201 | Saved with download status `pending` |
| 400 | Malformed JSON or invalid bookmark |
| 409 | `BOOKMARK_ALREADY_EXISTS` leaves the existing row unchanged |
| 500 | Internal error |

## GET /youtube/bookmarks

Returns a JSON array in unspecified order, or `[]` if empty. [database.js](../../modules/youtube/database.js) reconstructs `channel` from its name, ID and URL columns and decodes stored tags into a string array. Both fields can be null.

The response extends the bookmark with `created_at`, `updated_at`, `download_status`, `downloaded_at`, `file_path` and `download_error`. The schema allows `pending`, `downloading`, `completed`, `failed` and `skipped`. No download worker exists yet.
