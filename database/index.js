const path = require('node:path');
const { Pool, types } = require('pg');
const { createLogger } = require('../logger');
const log = createLogger('Database', 'magenta');

try {
  process.loadEnvFile(path.join(__dirname, '..', '.env'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

// Preserve the UTC string format expected by our Zod models.
const parseTimestamp = types.getTypeParser(types.builtins.TIMESTAMPTZ);
types.setTypeParser(types.builtins.TIMESTAMPTZ, value => parseTimestamp(value).toISOString());

const db = new Pool({
  host: process.env.PGHOST || '127.0.0.1',
  database: process.env.PGDATABASE || 'jarvis',
  user: process.env.PGUSER || 'jarvis',
  options: '-c timezone=UTC',
  connectionTimeoutMillis: 5000,
});
db.on('error', error => log.error('Idle connection failed:', error.message));

module.exports = db;
