# Scheduler

| Command | Behavior |
| --- | --- |
| `npm start` | HTTP server and one scheduler worker |
| `npm run server` | HTTP server only |
| `npm run worker` | Standalone scheduler worker |
| `npm run jobs:list` | Register missing definitions and list stored schedules |
| `npm run jobs:run -- gibson.check_integrity` | Run the demo immediately if enabled and available |

All commands above apply pending migrations. The Gibson job is a simulation. It logs a message and returns fictional data every minute while enabled. It makes no external requests. History is retained until removed.

The [YouTube job](modules/youtube.md#download-recovery) makes real downloads. Use server-only mode for bookmark testing. Task handlers receive a lease token and an abort signal along with the job name and schedule time. Stop child processes on abort. The scheduler gives handlers up to five seconds to clean up before terminating the worker thread.

## Configuration

Set these in the local `.env` and restart the worker to pick up changes.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SCHEDULER_POLL_INTERVAL_SECONDS` | 60 | Poll cadence and maximum timer lookahead |
| `SCHEDULER_MAX_CONCURRENCY` | 3 | Concurrent jobs per worker |
| `SCHEDULER_TIMEZONE` | America/New_York | Default timezone for new registrations |

Use [the Gibson example](../modules/gibson/schedules.js) as a template. Add the module's schedules to [the registry](../scheduler/registry.js). Give each handler a unique name and a five-field cron expression in minute, hour, day of month, month and weekday order. The handler runs in a fresh Node worker thread, receives `{ name, scheduled_for }` and should return JSON-compatible data.

Registration inserts missing rows only. PostgreSQL owns existing settings. When editing a schedule in the database, also set its next execution time. Disable the demo with the following command. Change FALSE to TRUE to enable it again.

```powershell
npm run query -- "UPDATE scheduled_jobs SET enabled = FALSE, updated_at = NOW() WHERE name = 'gibson.check_integrity'"
```

## Execution

- Poll immediately at startup. Only create local timers inside one polling interval. Recheck eligibility at execution with `FOR UPDATE SKIP LOCKED`. Multiple workers can see the same job.
- Claim and create the run in one short transaction. A 30-second lease renews every 10 seconds. A replacement claim marks an expired run interrupted. Only the current token can finalize a run.
- Run overdue work once. Calculate the next cron occurrence from completion time. Scheduled failures and timeouts use the job's retry delay until the retry budget runs out. Manual runs bypass the due time and do not schedule retries.
- Handlers should tolerate repeat execution. Lease expiry can allow another attempt after a crash or connectivity loss. A timeout terminates the thread but cannot undo an external side effect.
- Inspect `scheduled_job_runs` for intended time, actual start, completion, duration, result and error. Store no secrets in returned values or error messages.

```powershell
npm run query -- "SELECT j.name, r.status, r.manual, r.scheduled_for, r.started_at, r.duration_ms FROM scheduled_job_runs r JOIN scheduled_jobs j ON j.id = r.job_id ORDER BY r.id DESC LIMIT 10"
```
