CREATE TABLE scheduled_jobs (
    id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    cron TEXT NOT NULL,
    timezone TEXT NOT NULL,
    next_run_at TIMESTAMPTZ NOT NULL,
    last_run_at TIMESTAMPTZ,
    locked_by TEXT,
    locked_until TIMESTAMPTZ,
    lock_token UUID,
    timeout_seconds INTEGER NOT NULL CHECK (timeout_seconds BETWEEN 1 AND 2147483),
    max_retries INTEGER NOT NULL CHECK (max_retries >= 0),
    retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
    retry_delay_seconds INTEGER NOT NULL CHECK (retry_delay_seconds > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (num_nonnulls(locked_by, locked_until, lock_token) IN (0, 3))
);

CREATE INDEX scheduled_jobs_due ON scheduled_jobs (next_run_at, id) WHERE enabled;

CREATE TABLE scheduled_job_runs (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job_id INTEGER NOT NULL REFERENCES scheduled_jobs(id),
    worker_id TEXT NOT NULL,
    lock_token UUID NOT NULL UNIQUE,
    scheduled_for TIMESTAMPTZ NOT NULL,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at TIMESTAMPTZ,
    duration_ms BIGINT GENERATED ALWAYS AS
        (round(extract(epoch FROM (finished_at - started_at)) * 1000)::bigint) STORED,
    status TEXT NOT NULL DEFAULT 'running'
        CHECK (status IN ('running', 'completed', 'failed', 'timed_out', 'interrupted')),
    manual BOOLEAN NOT NULL DEFAULT FALSE,
    error TEXT,
    result JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX scheduled_job_history ON scheduled_job_runs (job_id, started_at DESC);
