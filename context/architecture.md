# Architecture

The development environment uses Node.js 24 on Windows 11. Run commands from the project root. Use `npm.cmd` in PowerShell if script execution policy blocks `npm`.

## Startup

1. `npm start` runs `index.js`. Loading the migration runner opens the [shared database](database.md).
2. Pending migrations run before module imports so SQLite statements can reference the latest schema.
3. Express parses JSON globally and mounts each router at its module prefix. The error handler follows the routers.
4. Direct execution starts the loopback listener. Importing `index.js` returns the Express app and still runs migrations.

## Adding a module

Follow the [YouTube module](modules/youtube.md) as a working example. Keep routes in `modules/<name>/index.js`, Zod schemas in `models.js` and persistence in `database.js` within that module. Mount the router in the root `index.js`. Reuse shared middleware and models where applicable.

## Testing

`npm test` uses `node:test`. The bookmark integration test copies application files into a temporary directory, starts Express on an ephemeral loopback port and uses a separate database. When adding a root file or directory imported at startup, check the copy list in [the test](../test/bookmarks.test.js).

The suite deliberately exercises an invalid response and a failing migration. Check the test summary when interpreting error logs.
