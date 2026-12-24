const { styleText } = require('node:util');

/** @typedef {(message: string, ...details: unknown[]) => void} LogWriter */

/**
 * Format text for emphasis.
 * @param {string} text
 * @returns {string}
 */
const bold = text => styleText('bold', text);

/**
 * Create a timestamped module logger.
 * @param {string} name - Module label
 * @param {string} [color] - Label color
 */
function createLogger(name, color = 'cyan') {
  /**
   * Build a log writer for one level.
   * @param {'log'|'warn'|'error'|'info'|'debug'} method - Console method
   * @param {string} levelColor - Message color
   * @returns {LogWriter}
   */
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
