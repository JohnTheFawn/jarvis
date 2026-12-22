const { styleText } = require('node:util');

const bold = text => styleText('bold', text);

function createLogger(name, color = 'cyan') {
  function writer(method, levelColor) {
    const stream = method === 'warn' || method === 'error' ? process.stderr : process.stdout;
    return (message, ...details) => {
      const time = new Date().toTimeString().slice(0, 8);
      console[method](
        styleText('gray', `[${time}]`, { stream }),
        styleText(['bold', color], `[${name}]`, { stream }),
        styleText(levelColor, message, { stream }),
        ...details
      );
    };
  }

  return {
    info: writer('info', 'cyan'),
    success: writer('log', 'green'),
    warn: writer('warn', 'yellow'),
    error: writer('error', 'red'),
    debug: writer('debug', 'gray'),
  };
}

module.exports = { createLogger, bold };
