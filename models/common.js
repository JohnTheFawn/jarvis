const { z } = require('zod');

const UtcDateTime = z.iso.datetime({ offset: true })
  .refine(value => Number.isFinite(Date.parse(value)), 'Invalid timestamp')
  .transform(value => new Date(value).toISOString());

const Timestamps = z.object({
  created_at: UtcDateTime,
  updated_at: UtcDateTime,
});

module.exports = { UtcDateTime, Timestamps };
