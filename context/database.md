# Database

[database/index.js](../database/index.js) configures a shared PostgreSQL pool using `pg`. Use bound parameters for application data. Use the same checked-out client for every statement in a transaction. Sessions use UTC and return `TIMESTAMPTZ` values as ISO strings.

## Local setup

Connect to the local server with `psql -h 127.0.0.1 -U postgres -d postgres`. For a fresh install, run these commands in psql. The password prompt is for a dedicated application role.

```sql
CREATE ROLE jarvis LOGIN;
\password jarvis
CREATE DATABASE jarvis OWNER jarvis;
```

Copy [the example](../.env.example) to `.env` if it does not already exist. Set `PGPASSWORD` locally to the jarvis role password. Keep credentials out of Git. Run `npm test` and then `npm run migrate`.

## Bringing over SQLite bookmarks

Stop the old server before the final import. Run `npm run import:sqlite` to read `data/jarvis.db` in read-only mode, apply PostgreSQL migrations and insert the bookmarks in one statement. Existing video IDs are skipped. Compare counts and keep the original file as a backup. Normal operation uses only PostgreSQL.

## Schema changes

1. Run `npm run migration:create -- add_example_column` with a descriptive name. The generator creates `database/migrations/<epoch_seconds>_<name>.sql`. Retry in the next second if the timestamp is taken.
2. Write forward-only SQL in the generated file. Leave transaction control to the runner. Comment-only placeholders prevent startup.
3. Run `npm test` against the isolated database. Check upgrades from existing records when changing stored data.
4. Use `npm run migrate` to apply pending files locally or let `npm start` apply them. Keep migration files with the application source.

The [runner](../database/migrate.js) sorts filenames and skips entries already in `schema_migrations`. Each migration and its UTC tracking record share one transaction. A failure rolls back that migration and stops startup. Leave applied files unchanged and create another migration for corrections.

## Inspection

The query command opens the real database and can execute writes. Use read-only queries for inspection.

```powershell
npm run query -- "SELECT filename, applied_at FROM schema_migrations ORDER BY filename"
npm run query -- "SELECT download_status, COUNT(*) AS total FROM youtube_bookmarks GROUP BY download_status"
```
