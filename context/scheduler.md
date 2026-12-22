# Scheduler

| Command | Behavior |
| --- | --- |
| `npm start` | HTTP server and one scheduler worker |
| `npm run server` | HTTP server only |
| `npm run worker` | Standalone scheduler worker |
| `npm run jobs:list` | List stored schedules |
| `npm run jobs:run -- gibson.check_integrity` | Run the demo immediately if enabled and available |

All commands above apply pending migrations. The Gibson job is a simulation. It logs a message and returns fictional data every minute while enabled. It makes no external requests. History is retained until removed.

The [YouTube job](modules/youtube.md#download-recovery) makes real downloads. Use server-only mode for bookmark testing. Task handlers receive a lease token and an abort signal along with the job name and schedule time. Stop child processes on abort. The scheduler gives handlers up to five seconds to clean up before terminating the worker thread.

## Configuration

Set these in the local `.env` and restart the worker to pick up changes.

| Variable | Default | Purpose |
| --- | --- | --- |
| `SCHEDULER_POLL_INTERVAL_SECONDS` | 60 | Poll cadence and maximum timer lookahead |
| `SCHEDULER_MAX_CONCURRENCY` | 3 | Concurrent jobs per worker |

Use [the Gibson handler](../modules/gibson/handlers.js) as a template. Add allowed handlers to [the registry](../scheduler/registry.js) with unique keys and strict Zod parameter schemas. New handler code requires a restart. A fresh worker thread receives the job name, handler key, validated parameters, scheduled time, lease token and abort signal. Return JSON-compatible data.

The [migration](../database/migrations/1797981346_database_managed_jobs.sql) seeds the two original schedules once. PostgreSQL owns schedule configuration. Multiple jobs can share a handler. Only existing handler keys are executable. Use the [scheduler API](../README.md#scheduler-api) to edit jobs without restarting. The next worker poll observes changes and claims recheck eligibility. A manual run executes in the API process even in server-only mode. Disabling a running job prevents subsequent claims without cancelling its active run.

Use five cron fields in minute, hour, day of month, month and weekday order. Changing cron, timezone or handler, or re-enabling a job, calculates a fresh next occurrence. Preview returns five possible times independent of job duration. To disable the demo directly in SQL, run the following command.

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
