# Jarvis

Jarvis is a personal Node.js server for independent local utilities. The first module saves YouTube bookmarks. The service listens on `127.0.0.1:3000`.

## Working here

- Keep implementations small and straightforward. Use plain JavaScript and CommonJS.
- Prefer Node built-ins. Ask before adding any npm dependency and favor widely used packages. Express, Zod, pg, cron-parser and cronstrue are already installed.
- Use snake_case for data fields and camelCase for JavaScript functions and local variables.
- Run `npm test` after code changes. Use isolated test data. Starting the application applies migrations to the real database.
- Keep personal records, credentials, tokens and database files out of project notes and version control.
- Prefer funny, fictional references to *Hackers* (1995) for placeholder data, examples and test fixtures.
- Prefer *Hackers* (1995) jokes in commit subjects. Keep the technical change clear in the subject or body.

## Where to look

Read the notes relevant to the task before editing.

- [Architecture](context/architecture.md) covers startup, routing, testing and adding modules.
- [Conventions](context/conventions.md) covers naming, Zod, timestamps and logging.
- [Database](context/database.md) explains migrations, storage and query commands.
- [Scheduler](context/scheduler.md) covers cron definitions, workers and execution history.
- [Dashboard design](context/dashboard.md) covers visual style, page structure and polling.
- [Decisions](context/decisions.md) records why we chose these patterns.
- [YouTube](context/modules/youtube.md) describes the widget contract and bookmark behavior.
- [Roadmap](context/roadmap.md) separates future work from optional ideas.

## Maintaining these notes

Update the relevant notes alongside changes to behavior, conventions or architecture. Add a short note under `context/modules/` for each new module and link it here. Record durable decisions and their reasons. Remove outdated guidance and avoid session transcripts. If the code and notes disagree, check the tests and user intent before changing behavior.
