const { createLogger } = require('../logger');
const log = createLogger('Database', 'magenta');
const fs = require('node:fs');
const path = require('node:path');

/**
 * Create a timestamped SQL file.
 * @param {string} title - Migration name
 * @throws {Error} Invalid name or duplicate timestamp.
 */
function createMigration(title) {
  const name = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  if (!name) throw new Error('Usage: npm run migration:create -- <name>');

  const directory = path.join(__dirname, 'migrations');
  fs.mkdirSync(directory, { recursive: true });
  const timestamp = Math.floor(Date.now() / 1000);
  if (fs.readdirSync(directory).some(file => file.startsWith(timestamp + '_'))) {
    throw new Error('A migration already exists for this second. Retry in a second.');
  }

  const file = path.join(directory, `${timestamp}_${name}.sql`);
  fs.writeFileSync(file, '-- ' + title.replace(/[\r\n]+/g, ' ') + '\n', { flag: 'wx' });
  log.success('Created migration:', path.relative(process.cwd(), file));
}

try {
  createMigration(process.argv.slice(2).join(' ').trim());
} catch (error) {
  log.error(error.message);
  process.exitCode = 1;
}
