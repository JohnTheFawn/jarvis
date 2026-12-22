const { createLogger } = require('../logger');
const log = createLogger('Database', 'magenta');
const sql = process.argv.slice(2).join(' ').trim();

if (!sql) {
  log.error('Usage: npm run query -- "SELECT * FROM youtube_bookmarks"');
  process.exitCode = 1;
} else {
  const db = require('./index');
  try {
    console.table(db.prepare(sql).all());
  } catch (error) {
    log.error(error.message);
    process.exitCode = 1;
  } finally {
    db.close();
  }
}
