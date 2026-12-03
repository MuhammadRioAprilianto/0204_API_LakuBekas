/**
 * Format respons seragam (SRS 4.4):
 * { "success": true/false, "message": "...", "data": ..., "meta": {...}, "errors": {...} }
 */
function ok(res, data = null, message = 'Berhasil', status = 200, meta = undefined) {
  const body = { success: true, message, data };
  if (meta) body.meta = meta;
  return res.status(status).json(body);
}

function created(res, data = null, message = 'Berhasil dibuat') {
  return ok(res, data, message, 201);
}

function fail(res, status, message, errors = undefined) {
  const body = { success: false, message };
  if (errors) body.errors = errors;
  return res.status(status).json(body);
}

module.exports = { ok, created, fail };
