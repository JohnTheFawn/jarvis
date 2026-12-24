/**
 * Parse the request body or send HTTP 400.
 * @param {import('zod').ZodType} model - Body schema
 * @param {string} [error] - Error code
 * @returns {import('express').RequestHandler}
 */
function validate(model, error = 'INVALID_BODY') {
  return (req, res, next) => {
    const result = model.safeParse(req.body);
    if (!result.success) {
      return res.status(400).json({ error, issues: result.error.issues });
    }
    req.body = result.data;
    next();
  };
}

module.exports = validate;
