ALTER TABLE youtube_bookmarks
    ADD COLUMN download_profile TEXT NOT NULL DEFAULT 'video'
    CHECK (download_profile IN ('audio', 'video'));

-- Only pre-existing bookmarks get a default. The widget chooses for new rows.
ALTER TABLE youtube_bookmarks ALTER COLUMN download_profile DROP DEFAULT;
