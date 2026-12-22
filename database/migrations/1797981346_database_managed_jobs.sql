ALTER TABLE scheduled_jobs
    ADD COLUMN handler TEXT,
    ADD COLUMN parameters JSONB NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(parameters) = 'object');

-- Original names were also the handler keys. Keep all IDs and run history.
UPDATE scheduled_jobs SET handler = name;
ALTER TABLE scheduled_jobs ALTER COLUMN handler SET NOT NULL;

INSERT INTO scheduled_jobs
    (name, handler, description, cron, timezone, next_run_at, timeout_seconds, max_retries, retry_delay_seconds)
VALUES
    ('gibson.check_integrity', 'gibson.check_integrity', 'Simulated Gibson integrity check',
     '* * * * *', 'America/New_York', date_trunc('minute', NOW()) + INTERVAL '1 minute', 30, 3, 10),
    ('youtube.process_downloads', 'youtube.process_downloads', 'Download the oldest eligible YouTube bookmark',
     '* * * * *', 'America/New_York', date_trunc('minute', NOW()) + INTERVAL '1 minute', 86400, 0, 60)
ON CONFLICT (name) DO NOTHING;

CREATE INDEX scheduled_runs_recent ON scheduled_job_runs (started_at DESC, id DESC);
