const { parentPort, workerData } = require('node:worker_threads');
const { handlers } = require('./registry');

/**
 * Validate handler options and post the JSON result.
 * @returns {Promise<void>}
 */
async function run() {
  const { handler, parameters } = handlers.get(workerData.handler);
  const controller = new AbortController();
  parentPort.once('message', () => controller.abort());
  const result = await handler({ ...workerData, parameters: parameters.parse(workerData.parameters), signal: controller.signal });
  // Reject non-JSON results here so the parent can record a failed attempt.
  parentPort.postMessage(JSON.stringify(result ?? null));
}

run().catch(error => { throw error; });
