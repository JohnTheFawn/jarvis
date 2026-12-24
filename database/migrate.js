const fs = require('node:fs');
const path = require('node:path');
const db = require('./index');
const { createLogger } = require('../logger');
const log = createLogger('Database', 'magenta');

/**
 * Apply pending SQL files in order.
 * @param {string} [directory] - Migration folder
 * @returns {Promise<void>}
 */
async function migrate(directory = path.join(__dirname, 'migrations')) {
  const files = fs.readdirSync(directory).filter(file => file.endsWith('.sql')).sort();
  const client = await db.connect();
  try {
    for (const file of files) {
      await client.query('BEGIN');
      // Serialize startup across processes before checking migration history.
      await client.query("SELECT pg_advisory_xact_lock(hashtext('jarvis.migrations'))");
      await client.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
          filename TEXT PRIMARY KEY,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      const applied = await client.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [file]);
      if (!applied.rowCount) {
        const sql = fs.readFileSync(path.join(directory, file), 'utf8');
        if (!sql.replace(/--.*$/gm, '').trim()) throw new Error('Empty migration: ' + file);
        log.info('Applying migration:', file);
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [file]);
      }
      await client.query('COMMIT');
    }
    log.success('Database is up to date');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  migrate().catch(error => {
    log.error(error.message);
    process.exitCode = 1;
  }).finally(() => db.end());
}

module.exports = migrate;
