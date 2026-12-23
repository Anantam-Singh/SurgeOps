class AppError extends Error {
  constructor(code, message, status = 500, details = null) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const badRequest = (message) => new AppError("VALIDATION_ERROR", message, 400);
const notFound = (message) => new AppError("NOT_FOUND", message, 404);

/** Same { success, data, error } envelope SurgeOps uses. */
const ok = (res, data, status = 200) => res.status(status).json({ success: true, data, error: null });

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  let { code, message, status, details } = err;
  if (err.name === "ValidationError" || err.name === "CastError") {
    [code, status] = ["VALIDATION_ERROR", 400];
  } else if (err.code === 11000) {
    [code, status, message] = ["CONFLICT", 409, `Already exists: ${Object.values(err.keyValue || {}).join(", ")}`];
  } else if (err.type === "entity.parse.failed" || err.type === "entity.too.large") {
    [code, status] = ["VALIDATION_ERROR", err.status];
  } else if (!(err instanceof AppError)) {
    console.error("Unhandled error:", err);
    [code, status, message] = ["INTERNAL_ERROR", 500, "Something went wrong on the inventory server."];
  }
  res.status(status).json({ success: false, data: null, error: { code, message, details: details ?? null } });
}

module.exports = { AppError, badRequest, notFound, ok, errorHandler };
