# Architecture

The development environment uses Node.js 24 on Windows 11. Run commands from the project root. Use `npm.cmd` in PowerShell if script execution policy blocks `npm`.

## Startup

1. Loading `index.js` creates the Express app and configures the [PostgreSQL pool](database.md).
2. Express parses JSON globally and mounts each router at its module prefix. The error handler follows the routers.
3. `npm start` runs migrations and registers jobs before starting the listener and [scheduler](scheduler.md). Importing the app by itself starts neither. Use `npm run server` for HTTP only.

## Adding a module

Follow the [YouTube module](modules/youtube.md) as a working example. Keep routes in `modules/<name>/index.js`, Zod schemas in `models.js` and persistence in `database.js` within that module. Mount the router in the root `index.js`. Reuse shared middleware and models where applicable.

## Testing

`npm test` uses `node:test`. Set `PGDATABASE` in the environment or local `.env` to enable the PostgreSQL integration test. It creates a unique schema, restricts the test pool to that schema and drops it afterwards. The HTTP server uses an ephemeral loopback port. SQLite import tests use a synthetic temporary file.

The suite deliberately exercises an invalid response and a failing migration. Check the test summary when interpreting error logs.
