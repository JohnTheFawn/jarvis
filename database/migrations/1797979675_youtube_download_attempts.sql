ALTER TABLE youtube_bookmarks
    ADD COLUMN download_attempts INTEGER NOT NULL DEFAULT 0 CHECK (download_attempts >= 0),
    ADD COLUMN retry_at TIMESTAMPTZ,
    ADD COLUMN download_token UUID;

CREATE INDEX youtube_pending ON youtube_bookmarks (bookmarked_at, video_id)
    WHERE download_status IN ('pending', 'downloading');
