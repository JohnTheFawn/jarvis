# Design decisions

- **Portfolio publication.** Jarvis is public-facing for review. Keep the [rights notice](../LICENSE) and `UNLICENSED` package metadata unless the owner changes the licensing decision. The npm private flag prevents accidental package publication.

- **Local access.** Bind to IPv4 loopback because the browser widget and Jarvis run on the same machine. The service has no authentication.
- **Plain JavaScript and few dependencies.** Express handles HTTP and Zod supplies reusable runtime models. This keeps the development workflow familiar without a build step.
- **PostgreSQL.** Row-level locks and `SKIP LOCKED` coordinate scheduler workers. Native timestamps and arrays simplify bookmark storage. Only the legacy importer and tests use SQLite.
- **Scheduling.** Use cron-parser for five-field schedules. Claim jobs only when due so future timers hold no database locks. Run missed work once and skip occurrences during execution to prevent a backlog.
- **Snake case.** Matching field names across the widget, models and SQL removes repetitive aliases. The database layer still handles nested channel objects.
- **UTC storage.** Offset-aware input preserves the instant across time zones and daylight saving changes. Local formatting belongs at display time.
- **Duplicate bookmarks.** HTTP 409 preserves the original bookmark time, metadata and download progress. The video ID identifies one saved video across playlists.
