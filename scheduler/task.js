const { parentPort, workerData } = require('node:worker_threads');
const { handlers } = require('./registry');

async function run() {
  const handler = handlers.get(workerData.name);
  const result = await handler(workerData);
  // Reject non-JSON results here so the parent can record a failed attempt.
  parentPort.postMessage(JSON.stringify(result ?? null));
}

run().catch(error => { throw error; });
