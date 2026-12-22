-- create_youtube_bookmarks
CREATE TABLE youtube_bookmarks (
    video_id TEXT PRIMARY KEY NOT NULL,
    url TEXT NOT NULL,
    original_url TEXT,
    title TEXT NOT NULL,
    description TEXT,
    upload_date TEXT,
    channel_name TEXT,
    channel_id TEXT,
    channel_url TEXT,
    thumbnail TEXT,
    duration INTEGER,
    tags TEXT,
    category TEXT,
    playlist_id TEXT,
    bookmarked_at TEXT NOT NULL,
    download_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (download_status IN ('pending', 'downloading', 'completed', 'failed', 'skipped')),
    downloaded_at TEXT,
    file_path TEXT,
    download_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
