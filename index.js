const express = require('express');
const migrate = require('./database/migrate');
const { createLogger } = require('./logger');
const log = createLogger('Jarvis', 'cyan');

const app = express();

app.use(express.json());
app.use('/youtube', require('./modules/youtube'));

app.use((error, req, res, next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'INVALID_JSON' });
  }
  if (error.status) return next(error);
  log.error('Request failed:', error);
  res.status(500).json({ error: 'INTERNAL_SERVER_ERROR' });
});

if (require.main === module) {
  migrate().then(() => {
    app.listen(3000, '127.0.0.1', () => {
      log.success('Listening on', 'http://127.0.0.1:3000');
    });
  }).catch(async error => {
    log.error('Database startup failed:', error.message);
    process.exitCode = 1;
    await require('./database').end();
  });
}

module.exports = app;
