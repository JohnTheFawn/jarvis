const { createLogger } = require('../logger');
const log = createLogger('Database', 'magenta');
const fs = require('node:fs');
const path = require('node:path');
const db = require('./index');

function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);
  const applied = db.prepare('SELECT 1 FROM schema_migrations WHERE filename = ?');
  const record = db.prepare('INSERT INTO schema_migrations (filename, applied_at) VALUES (?, ?)');
  const directory = path.join(__dirname, 'migrations');
  const files = fs.readdirSync(directory).filter(file => file.endsWith('.sql')).sort();

  for (const file of files) {
    if (applied.get(file)) continue;
    const sql = fs.readFileSync(path.join(directory, file), 'utf8');
    if (!sql.replace(/--.*$/gm, '').trim()) {
      throw new Error('Empty migration: ' + file);
    }

    log.info('Applying migration:', file);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(sql);
      record.run(file, new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw error;
    }
  }
  log.success('Database is up to date');
}

if (require.main === module) {
  migrate();
  db.close();
}

module.exports = migrate;
