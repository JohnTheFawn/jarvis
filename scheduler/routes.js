const express = require('express');
const { randomUUID } = require('node:crypto');
const { z } = require('zod');
const { createLogger } = require('../logger');
const { handlers } = require('./registry');
const { transaction, claim } = require('./database');
const { Timing, Schedule, CreateJob, UpdateJob, RunStatus, preview, Settings } = require('./models');
const dashboard = require('./dashboard');
const execute = require('./execute');

const log = createLogger('Scheduler', 'green');
const router = express.Router();
const jobId = z.coerce.number().int().positive().max(2147483647);
const runId = z.string().regex(/^[1-9]\d{0,18}$/).refine(id => BigInt(id) <= 9223372036854775807n);
const filters = z.strictObject({
  job_id: jobId.optional(),
  status: RunStatus.optional(),
  manual: z.enum(['true', 'false']).optional(),
  worker_id: z.string().min(1).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(2147483647).default(0),
});
const running = new Map();

function invalid(issues) {
  throw Object.assign(new Error('Invalid request'), { issues });
}

function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) invalid(result.error.issues);
  return result.data;
}

function describe(job) {
  try {
    return preview(job);
  } catch {
    invalid([{ path: ['cron'], message: 'Invalid cron expression or timezone' }]);
  }
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const host = req.get('host');
  const origin = req.get('origin');
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host) ||
      (origin && origin !== 'http://' + host) || req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'FORBIDDEN_ORIGIN' });
  }
  next();
});

router.param('id', (req, res, next, value) => {
  req.jobId = parse(jobId, value);
  next();
});

router.get('/handlers', (req, res) => {
  res.json(Array.from(handlers.values(), ({ name, description, parameters }) => ({
    name, description, parameters: z.toJSONSchema(parameters),
  })));
});
router.post('/preview', (req, res) => res.json(describe(parse(Timing, req.body))));
router.get('/stats', async (req, res) => res.json(await dashboard.stats()));
router.get('/jobs', async (req, res) => res.json(await dashboard.jobs()));
router.get('/jobs/:id', async (req, res) => {
  const [job] = await dashboard.jobs(req.jobId);
  if (!job) return res.status(404).json({ error: 'JOB_NOT_FOUND' });
  res.json({ ...job, ...describe(job) });
});

router.get(['/runs', '/jobs/:id/runs'], async (req, res) => {
  const filter = parse(filters, req.query);
  if (req.jobId) filter.job_id = req.jobId;
  res.json(await dashboard.runs(filter));
});
router.get('/runs/:runId', async (req, res) => {
  const run = await dashboard.run(parse(runId, req.params.runId));
  if (!run) return res.status(404).json({ error: 'RUN_NOT_FOUND' });
  res.json(run);
});

router.post('/jobs', async (req, res) => {
  const job = parse(Schedule, parse(CreateJob, req.body));
  const next = describe(job).occurrences[0];
  const saved = await transaction(async client => {
    const { rows: [row] } = await client.query(`
      INSERT INTO scheduled_jobs (name, description, handler, parameters, enabled,
        cron, timezone, timeout_seconds, max_retries, retry_delay_seconds, next_run_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id
    `, [job.name, job.description, job.handler, job.parameters, job.enabled, job.cron,
      job.timezone, job.timeout_seconds, job.max_retries, job.retry_delay_seconds, next]);
    return (await dashboard.jobs(row.id, client))[0];
  });
  res.status(201).json(saved);
});

async function update(req, res, changes) {
  const result = await transaction(async client => {
    const { rows: [current] } = await client.query(
      'SELECT *, locked_until > NOW() AS active FROM scheduled_jobs WHERE id = $1 FOR UPDATE',
      [req.jobId]
    );
    if (!current) return { status: 404, body: { error: 'JOB_NOT_FOUND' } };
    if (current.active && Object.keys(changes).some(key => key !== 'enabled')) {
      return { status: 409, body: { error: 'JOB_RUNNING' } };
    }
    const job = parse(Schedule, { ...current, ...changes });
    const reset = job.cron !== current.cron || job.timezone !== current.timezone ||
      job.handler !== current.handler || (job.enabled && !current.enabled);
    const next = reset ? describe(job).occurrences[0] : current.next_run_at;
    await client.query(`
      UPDATE scheduled_jobs SET name=$2, description=$3, handler=$4, parameters=$5,
        enabled=$6, cron=$7, timezone=$8, timeout_seconds=$9, max_retries=$10,
        retry_delay_seconds=$11, next_run_at=$12, retry_count=$13, updated_at=NOW()
      WHERE id=$1
    `, [current.id, job.name, job.description, job.handler, job.parameters, job.enabled, job.cron,
      job.timezone, job.timeout_seconds, job.max_retries, job.retry_delay_seconds, next,
      reset ? 0 : current.retry_count]);
    return { status: 200, body: (await dashboard.jobs(current.id, client))[0] };
  });
  res.status(result.status).json(result.body);
}

router.patch('/jobs/:id', (req, res) => update(req, res, parse(UpdateJob, req.body)));
router.post('/jobs/:id/enable', (req, res) => update(req, res, { enabled: true }));
router.post('/jobs/:id/disable', (req, res) => update(req, res, { enabled: false }));

router.post('/jobs/:id/run', async (req, res) => {
  if (running.size >= Settings.parse(process.env).SCHEDULER_MAX_CONCURRENCY) {
    return res.status(429).json({ error: 'MANUAL_RUN_LIMIT' });
  }
  const controller = new AbortController();
  const work = (async () => {
    const job = await claim(req.jobId, 'http-' + randomUUID(), true);
    if (!job) {
      const [existing] = await dashboard.jobs(req.jobId);
      if (!existing) return res.status(404).json({ error: 'JOB_NOT_FOUND' });
      return res.status(409).json({ error: existing.enabled ? 'JOB_RUNNING' : 'JOB_DISABLED' });
    }
    res.status(202).json({ job_id: job.id, run_id: job.run_id });
    await execute(job, controller.signal);
  })();
  running.set(controller, work);
  try {
    await work;
  } catch (error) {
    if (!res.headersSent) throw error;
    log.error('Manual run failed:', error.message);
  } finally {
    running.delete(controller);
  }
});

router.stopManualRuns = async () => {
  for (const controller of running.keys()) controller.abort();
  await Promise.allSettled(running.values());
};

router.use((error, req, res, next) => {
  if (error.issues && !(error instanceof z.ZodError)) {
    return res.status(400).json({ error: 'INVALID_REQUEST', issues: error.issues });
  }
  if (error.code === '23505') return res.status(409).json({ error: 'JOB_NAME_EXISTS' });
  next(error);
});

module.exports = router;
