/**
 * Callable Adapter Middleware
 * Translates Firebase httpsCallable protocol requests into standard req.body/params
 * and sends back responses in { result: data } shape.
 */
function callableHandler(fn) {
  return async (req, res, next) => {
    try {
      // If called via httpsCallable, payload is in req.body.data
      const data = (req.body && req.body.data !== undefined) ? req.body.data : req.body;
      const context = {
        auth: req.auth || null,
        rawRequest: req
      };

      const result = await fn(data, context);

      // If client called via httpsCallable (has req.body.data), return { result }
      if (req.body && req.body.data !== undefined) {
        return res.status(200).json({ result });
      }

      // Otherwise standard REST response
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      if (req.body && req.body.data !== undefined) {
        return res.status(err.status || 500).json({
          error: {
            message: err.message || 'Internal server error',
            status: err.code || 'INTERNAL'
          }
        });
      }
      next(err);
    }
  };
}

module.exports = { callableHandler };
