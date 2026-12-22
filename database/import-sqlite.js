const path = require('node:path');
const db = require('./index');
const migrate = require('./migrate');
const { createLogger } = require('../logger');
const log = createLogger('Import', 'magenta');

function readBookmarks(file) {
  const { DatabaseSync } = require('node:sqlite');
  const sqlite = new DatabaseSync(file, { readOnly: true });
  try {
    return sqlite.prepare('SELECT * FROM youtube_bookmarks').all().map(row => ({
      ...row,
      tags: row.tags == null ? null : JSON.parse(row.tags),
    }));
  } finally {
    sqlite.close();
  }
}

async function importBookmarks(file) {
  const rows = readBookmarks(file);
  await migrate();
  // Match columns by name and insert the whole snapshot atomically.
  const result = await db.query(`
    INSERT INTO youtube_bookmarks
    SELECT * FROM jsonb_populate_recordset(NULL::youtube_bookmarks, $1::jsonb)
    ON CONFLICT (video_id) DO NOTHING
  `, [JSON.stringify(rows)]);
  return { inserted: result.rowCount, skipped: rows.length - result.rowCount };
}

if (require.main === module) {
  importBookmarks(path.join(__dirname, '..', 'data', 'jarvis.db'))
    .then(result => log.success('Bookmarks imported:', result))
    .catch(error => {
      log.error(error.message);
      process.exitCode = 1;
    }).finally(() => db.end());
}

module.exports = { readBookmarks, importBookmarks };
