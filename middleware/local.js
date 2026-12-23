module.exports = function local(req, res, next) {
  res.set('Cache-Control', 'no-store');
  const host = req.get('host');
  const origin = req.get('origin');
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host) ||
      (origin && origin !== 'http://' + host) || req.get('sec-fetch-site') === 'cross-site') {
    return res.status(403).json({ error: 'FORBIDDEN_ORIGIN' });
  }
  next();
};
