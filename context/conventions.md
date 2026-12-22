# Conventions

| Element | Style | Example |
| --- | --- | --- |
| API properties, SQL tables and columns | snake_case | `download_status` |
| Functions and local variables | camelCase | `saveBookmark` |
| Zod models | PascalCase | `YouTubeBookmark` |
| Named constants and error codes | UPPER_SNAKE_CASE | `INVALID_BOOKMARK` |
| Multiword URL segments | kebab-case | `download-history` |

## Placeholder data

Use synthetic data in tests, documentation and demos. Whenever practical, make it a joke about *Hackers* (1995). For example, let Zero Cool host a cooking show about cookies. Keep the values appropriate for the behavior being tested and leave real bookmarks and personal timestamps out of fixtures.

## Commit messages

Use a *Hackers* (1995) reference when a good one fits. If the punchline leaves the change unclear, explain it in the commit body. For example

```text
Mess with the best, migrate like the rest

Move Jarvis from SQLite to PostgreSQL and add a repeatable bookmark importer.
```

## Validation and time

Use [validate](../middleware/validate.js) for request bodies. It replaces `req.body` with parsed data or returns HTTP 400 with an error code and Zod issues. Validate JSON responses with `.parse()` before sending. Invalid server output should produce a generic 500.

Define shared fields once. Extend the base Zod model with `.extend()` and spread `...Timestamps.shape` into models that expose creation and update times. Use `.required()` when nullable response fields must be present.

Reuse [UtcDateTime and Timestamps](../models/common.js). Accept ISO timestamps with a timezone offset or Z and normalize to UTC with milliseconds. Generate server timestamps with `new Date().toISOString()`. Use local time for display only.

## Logging

Use [createLogger](../logger.js) with a short module name and color. Methods include `info`, `success`, `warn`, `error` and `debug`. Pass additional values separately. Use `bold()` for emphasis. Console timestamps use local time.

```js
const log = createLogger('YouTube', 'red');
log.success('Bookmark saved:', bold(bookmark.title));
```
