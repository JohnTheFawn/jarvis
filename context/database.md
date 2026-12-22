# Database

[database/index.js](../database/index.js) opens a shared synchronous SQLite connection at `data/jarvis.db`, creating the directory as needed. Foreign keys and WAL mode are enabled. The entire `data/` directory is ignored. Use prepared statements with bound parameters for application data.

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
