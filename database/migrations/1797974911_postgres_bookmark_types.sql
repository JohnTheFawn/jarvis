-- Convert the original text columns before importing any SQLite rows.
ALTER TABLE youtube_bookmarks
    ALTER COLUMN upload_date TYPE TIMESTAMPTZ USING upload_date::timestamptz,
    ALTER COLUMN bookmarked_at TYPE TIMESTAMPTZ USING bookmarked_at::timestamptz,
    ALTER COLUMN downloaded_at TYPE TIMESTAMPTZ USING downloaded_at::timestamptz,
    ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at::timestamptz,
    ALTER COLUMN updated_at TYPE TIMESTAMPTZ USING updated_at::timestamptz,
    ALTER COLUMN created_at SET DEFAULT NOW(),
    ALTER COLUMN updated_at SET DEFAULT NOW();

ALTER TABLE youtube_bookmarks ADD COLUMN tag_values TEXT[];
UPDATE youtube_bookmarks
SET tag_values = ARRAY(SELECT json_array_elements_text(tags::json))
WHERE tags IS NOT NULL;
ALTER TABLE youtube_bookmarks DROP COLUMN tags;
ALTER TABLE youtube_bookmarks RENAME COLUMN tag_values TO tags;
