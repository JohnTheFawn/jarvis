const express = require('express');
const { createLogger } = require('./logger');
const log = createLogger('Jarvis', 'cyan');

const app = express();

app.use(express.json());
app.use('/api', require('./api'));
app.get('/', (req, res) => res.redirect('/scheduler/'));
app.use(express.static(require('node:path').join(__dirname, 'public')));

/** Map invalid JSON and unexpected errors to HTTP responses. */
app.use((error, req, res, next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'INVALID_JSON' });
  }
  if (error.status) return next(error);
  log.error('Request failed:', error);
  res.status(500).json({ error: 'INTERNAL_SERVER_ERROR' });
});

module.exports = app;

if (require.main === module) require('./scheduler')('both');
