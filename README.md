# Jarvis

Jarvis is a local Node.js server for personal utilities. It saves YouTube bookmarks and runs scheduled tasks backed by PostgreSQL. The API listens on `http://127.0.0.1:3000` and has no authentication. Keep it on loopback.

| Feature | What works today |
| --- | --- |
| YouTube bookmarks | Save video metadata with the [browser widget](modules/youtube/quick-bookmark.user.js), reject duplicates and list bookmarks as JSON. |
| Scheduler | Run cron jobs across workers with leases, retries, timeouts and execution history. The included Gibson check is a simulation. |
| Database | Apply versioned SQL migrations and query PostgreSQL. |

**Starting a worker enables automatic downloads of pending bookmarks.** Use `npm run server` for the dashboard and API without a worker. See [YouTube downloads](#youtube-downloads) before starting a worker with an existing collection.

## Scheduler dashboard

Open [Scheduler](http://127.0.0.1:3000/scheduler/) after starting the server. The root URL redirects here. Choose **New job** to select a handler, preview the next five cron occurrences and configure retries. Select a job to inspect its schedule or an execution to see its result or error. Times display in your browser’s time zone. Hover over a timestamp for UTC.

**Run now** executes an enabled job after confirmation, even in server-only mode. Try `gibson.check_integrity` for a simulation. The dashboard polls the [scheduler API](#scheduler-api) every five seconds while visible. “API connected” confirms server reachability only.

The [design notes](context/dashboard.md) cover the Gibson skyline inspired by *Hackers* (1995), the palette and layout. The page uses vanilla HTML, CSS and JavaScript with no build step.

## YouTube library

Open [YouTube](http://127.0.0.1:3000/youtube/) to search by title, channel or video ID. Filter by profile or status and sort by title, duration, upload date or bookmark date. The library shows 25 bookmarks per page. Thumbnail requests go directly to YouTube as images come into view.

Select a row to inspect metadata, download attempts, errors and the local file path. **Retry** resets a failed bookmark to pending for the next eligible worker run. Changing a failed bookmark’s profile leaves it failed until you choose **Retry**. Removing a bookmark keeps downloaded files on disk.

## Windows 11 setup

These instructions use PowerShell. The project has been tested with Node.js 24.14.1 and PostgreSQL 19. Run the commands from the project root unless a step says otherwise.

### 1. Install Node.js and PostgreSQL

1. Download the [Node.js Windows installer](https://nodejs.org/en/download) (`.msi`). Choose the Node.js 24 LTS line and keep npm and the PATH option enabled.
2. Get the [PostgreSQL Windows installer](https://www.postgresql.org/download/windows/). Select **PostgreSQL Server** and **Command Line Tools**. pgAdmin is optional. Jarvis does not require Stack Builder.
3. Keep port **5432** if available. Save the installer password for the `postgres` administrator in a password manager. You'll create a separate application password below.
4. Open a new PowerShell window and check the installation.

```powershell
node --version
npm --version
psql --version
pg_isready -h 127.0.0.1 -p 5432
```

Expect `accepting connections`. If PowerShell cannot find `psql`, add the PostgreSQL `bin` directory to your user PATH or run this for the current session, replacing `19` with your installed major version.

```powershell
$env:Path += ';C:\Program Files\PostgreSQL\19\bin'
```

If PowerShell blocks `npm.ps1`, use `npm.cmd` in place of `npm` throughout.

### 2. Install project dependencies

In the directory containing [package.json](package.json), install the versions pinned in the lockfile.

```powershell
npm ci
```

Jarvis uses CommonJS, Express, Zod, `pg`, `cron-parser` and `cronstrue`. There is no build step.

### 3. Create the application database

For a fresh installation, connect as the PostgreSQL administrator. Enter the installer password at the prompt.

```powershell
psql -h 127.0.0.1 -p 5432 -U postgres -d postgres
```

At the `postgres=#` prompt, run the following lines one at a time. When `\password` prompts you, choose a new password for the `jarvis` role and confirm it.

```sql
CREATE ROLE jarvis LOGIN;
\password jarvis
CREATE DATABASE jarvis OWNER jarvis;
ALTER DATABASE jarvis SET timezone TO 'UTC';
\q
```

If you already have a Jarvis installation, reuse its role, database and configuration. The application role needs permission to create tables and test schemas in its database.

### 4. Configure Jarvis

Back in PowerShell, create a local configuration file and open it.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

Set `PGPASSWORD` to the **jarvis role password** from step 3. Quote values containing `#` or spaces. Save and close the file. Keep credentials in the Git-ignored `.env` file and leave [.env.example](.env.example) free of secrets.

| Setting | Default | Purpose |
| --- | --- | --- |
| `PGHOST` / `PGPORT` | `127.0.0.1` / `5432` | PostgreSQL address |
| `PGDATABASE` / `PGUSER` | `jarvis` / `jarvis` | Database and login role |
| `PGPASSWORD` | Empty | Set locally |
| `YOUTUBE_DOWNLOAD_PATH` | Set in `.env` | Base folder for downloads. Audio maps to `Music` and video to `Videos`. |
| `YOUTUBE_TOOLS_PATH` | Set in `.env` | Folder containing yt-dlp, FFmpeg and ffprobe. Leave blank to use PATH. |
| `YOUTUBE_IDLE_TIMEOUT_SECONDS` | 900 | Stop after 15 minutes without observable progress |
| `SCHEDULER_POLL_INTERVAL_SECONDS` | `60` | Poll frequency and maximum lookahead |
| `SCHEDULER_MAX_CONCURRENCY` | `3` | Simultaneous jobs per worker |

### 5. Test and start

```powershell
npm test
npm start
```

The PostgreSQL tests use disposable schemas. Without `PGDATABASE`, the integration tests are skipped. The suite deliberately logs a validation error and a timeout. Check the final test summary.

Startup applies pending migrations and starts the API and one worker. Open [GET /api/youtube/bookmarks](http://127.0.0.1:3000/api/youtube/bookmarks) in your browser. A fresh database returns `[]`. Press **Ctrl+C** to stop Jarvis.

### Troubleshooting

- **`EADDRINUSE` on port 3000** means another process is listening. Check with `Get-NetTCPConnection -LocalPort 3000 -State Listen`. If Jarvis is already running, use that instance or stop it in its original terminal before restarting.
- **`ECONNREFUSED` on port 5432** usually means PostgreSQL is stopped or listening on another port. Check `Get-Service *postgres*` and compare the server port with `PGPORT`.
- **Password authentication failed** means the server rejected the login. Check the role and password with `psql -h 127.0.0.1 -U jarvis -d jarvis -W`. Existing shell environment variables take precedence over `.env`.

## Install the YouTube widget

**Upgrading from 1.1.0 or earlier?** Replace the installed script with version 1.2.0. All API routes now start with `/api`.

1. Open [quick-bookmark.user.js](modules/youtube/quick-bookmark.user.js) and copy the entire file, including the userscript header.
2. In your userscript manager, replace the contents of **YouTube Quick Bookmark** or create a new script if you don't have one. Save and enable a single copy.
3. Start Jarvis and reload a YouTube watch page. Click **Video** or **Audio** in the bottom left to save that profile. Allow access to `127.0.0.1` if prompted.

**Saved** confirms a pending bookmark. **Exists** means Jarvis kept the original profile. Hover over **Failed** for details. The widget saves one video even when watching a playlist.

## YouTube downloads

Install [yt-dlp](https://github.com/yt-dlp/yt-dlp/releases) and [FFmpeg with ffprobe](https://ffmpeg.org/download.html). On Windows, point `YOUTUBE_TOOLS_PATH` at the directory containing all three executables. Set `YOUTUBE_DOWNLOAD_PATH` to a writable base directory. The worker creates missing output folders. Jarvis uses its Node executable for yt-dlp's JavaScript runtime and ignores personal yt-dlp configuration files.

| Profile | Output |
| --- | --- |
| `video` | MKV in `Videos`, best available video and audio, SponsorBlock sponsor segments removed when available |
| `audio` | Audio in `Music`, retaining the source codec when possible |

Both profiles request metadata and embedded artwork. The worker uses a single watch URL derived from the video ID. Output filenames include that ID. Use only media you have permission to download.

With automatic workers stopped, run **one** eligible bookmark manually and inspect the results.

```powershell
npm run jobs:run -- youtube.process_downloads
npm run query -- "SELECT video_id, download_profile, download_status, download_attempts, retry_at, download_error, file_path FROM youtube_bookmarks ORDER BY bookmarked_at"
```

`npm start` and `npm run worker` schedule one eligible bookmark per minute, oldest first. A long download skips overlapping runs. Failed attempts wait five minutes before retrying. After three attempts the bookmark stays failed. See [download recovery](context/modules/youtube.md#download-recovery) for timeout settings and manual retries.

## Try the bookmark API

Use `npm run server` without a worker for this example. It saves a fictional video in your configured database. Replace the ID and URL with a real video before testing downloads.

```powershell
$bookmark = @{
  video_id = 'ZeroCool404'
  download_profile = 'audio'
  url = 'https://www.youtube.com/watch?v=ZeroCool404'
  title = 'Zero Cool Bakes Cookies, Clears Cache, Loses Entire Batch'
  bookmarked_at = '1995-09-15T13:37:00-04:00'
  channel = @{ name = 'Hack the Pantry' }
  tags = @('cookies', 'Zero Cool')
} | ConvertTo-Json

Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:3000/api/youtube/bookmark' -ContentType 'application/json' -Body $bookmark
Invoke-RestMethod 'http://127.0.0.1:3000/api/youtube/bookmarks' | ConvertTo-Json -Depth 5
```

| Endpoint | Behavior |
| --- | --- |
| `POST /api/youtube/bookmark` | Requires `video_id`, `url`, `title`, `bookmarked_at` and `download_profile`. Returns 201 on creation, 400 for invalid input or 409 for an existing video ID. Duplicates leave the original record untouched. |
| `GET /api/youtube/bookmarks` | Returns all bookmarks as an array, including download status and timestamps. |
| `GET /api/youtube/library` | Returns `{ items, total }`. Accepts `q`, `profile`, `status`, `sort`, `direction`, `limit` and `offset`. |
| `GET /api/youtube/stats` | Returns library counts across all pages. |
| `GET /api/youtube/bookmarks/:id` | Looks up a bookmark by video ID. |
| `PATCH /api/youtube/bookmarks/:id` | Updates `download_profile` for pending, failed or skipped bookmarks. |
| `POST /api/youtube/bookmarks/:id/retry` | Clears the error, attempts and retry delay on a failed bookmark. |
| `DELETE /api/youtube/bookmarks/:id` | Removes the record. Returns 409 during an active download. |

Set `download_profile` to `audio` or `video`. Send a single video URL without a playlist in `url`. Use snake_case fields and include a UTC offset or `Z` on timestamps. Jarvis normalizes timestamps to UTC. See the [YouTube notes](context/modules/youtube.md) for optional fields.

## Scheduler

The enabled `gibson.check_integrity` demo runs every minute while a worker is active. It logs a fictional result and writes an execution record. It makes no external requests. Use `npm run server` to serve the dashboards and API without a worker.

Workers poll at startup and look ahead one polling interval. They claim jobs in PostgreSQL only when due. After downtime, an overdue job runs once. A long-running job skips occurrences that passed during execution and resumes at the next cron time.

```powershell
npm run jobs:list
npm run jobs:run -- gibson.check_integrity
npm run query -- "SELECT status, scheduled_for, started_at, duration_ms FROM scheduled_job_runs ORDER BY id DESC LIMIT 5"
```

A migration seeds the two default schedules once and preserves existing settings and run history. PostgreSQL stores each job's name, handler key, parameters, cron expression, timezone, timeout and retries. Change those through the API. The old `SCHEDULER_TIMEZONE` and `YOUTUBE_MAX_RUNTIME_SECONDS` environment settings are retired. The [scheduler guide](context/scheduler.md) covers handlers, retries and lease recovery.

## Scheduler API

Use `http://127.0.0.1:3000/api/scheduler` as the base URL. Start with [jobs](http://127.0.0.1:3000/api/scheduler/jobs) and [available handlers](http://127.0.0.1:3000/api/scheduler/handlers). Browser requests must come from the same origin. The API is local and unauthenticated.

| Method | Relative path | Result |
| --- | --- | --- |
| GET | `/handlers` | Handler names, descriptions and parameter schemas |
| POST | `/preview` | Send `cron` and `timezone` for a description and five UTC occurrences |
| GET | `/stats` | Total, enabled and running jobs, 24-hour completion and failure counts, and server time |
| GET | `/jobs`, `/jobs/:id` | Current state, last outcome and duration. Details include upcoming occurrences. |
| POST | `/jobs` | Create a job with a unique name, a known handler and a five-field cron expression |
| PATCH | `/jobs/:id` | Edit configuration. A supplied parameters object replaces the previous one. |
| POST | `/jobs/:id/enable`, `/jobs/:id/disable` | Change future eligibility. An active run may finish. |
| POST | `/jobs/:id/run` | Start an enabled job immediately, including in API-only mode. Returns HTTP 202 with `run_id`. |
| GET | `/runs`, `/jobs/:id/runs` | Paginated history, newest first |
| GET | `/runs/:id` | Full run details including result or error |

History accepts `job_id`, `status`, `manual`, `worker_id`, `from` (inclusive), `to` (exclusive), `limit` (1–100, default 25) and `offset`. Send timestamps with offsets or Z. Responses include `items` and `has_more`. Run IDs are strings.

Create a disabled test schedule from PowerShell, then enable it and trigger the simulation.

```powershell
$api = 'http://127.0.0.1:3000/api/scheduler'
$body = @{
  name = 'Acid Burn checks the Gibson'
  handler = 'gibson.check_integrity'
  cron = '37 13 * * *'
  timezone = 'America/New_York'
  enabled = $false
} | ConvertTo-Json
$job = Invoke-RestMethod "$api/jobs" -Method Post -ContentType 'application/json' -Body $body
Invoke-RestMethod "$api/jobs/$($job.id)/enable" -Method Post
$run = Invoke-RestMethod "$api/jobs/$($job.id)/run" -Method Post
Invoke-RestMethod "$api/runs/$($run.run_id)"
```

New jobs default to enabled, New York time, a 300-second timeout, zero retries and a 60-second retry delay. Set `timeout_seconds`, `max_retries` and `retry_delay_seconds` explicitly for long jobs. The seeded YouTube job uses 86400 seconds. Its handler accepts `{"profile":"audio"}`, `{"profile":"video"}` or `{}` for either. Disable the original unfiltered schedule when splitting downloads into separate schedules.

## Command reference

| Command | Purpose |
| --- | --- |
| `npm start` | Start the API and scheduler together |
| `npm run server` | Start the dashboard and API without a worker |
| `npm run worker` | Start a standalone scheduler worker |
| `npm run jobs:list` | List registered schedules |
| `npm run jobs:run -- <name>` | Run an enabled, available job immediately |
| `npm test` | Run the Node.js test suite |
| `npm run query -- "SELECT COUNT(*) FROM youtube_bookmarks"` | Run SQL against the configured database. This command can also write data. |
| `npm run migration:create -- <name>` | Generate a timestamped SQL file in [database/migrations](database/migrations) |
| `npm run migrate` | Apply pending migrations without starting the server |

See the [database guide](context/database.md) for the migration workflow.

## Project layout

The [Express entry point](index.js) mounts routers from [modules](modules). Shared [Zod models](models) and [middleware](middleware) handle validation. The [database layer](database) owns the connection pool and migrations. The [scheduler](scheduler) coordinates workers. See [architecture](context/architecture.md) and [conventions](context/conventions.md) for development notes.

## License

Copyright 2026. All rights reserved. Jarvis is published for portfolio review. See [LICENSE](LICENSE) for terms.
