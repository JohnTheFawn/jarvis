const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const directory = path.join(__dirname, '..', 'data');
fs.mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(path.join(directory, 'jarvis.db'));
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

module.exports = db;
