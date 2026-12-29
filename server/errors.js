class AppError extends Error {
  statusCode;
  code;
  details;
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
class ConflictError extends AppError {
  constructor(message, code = "CONFLICT", details) {
    super(409, code, message, details);
    this.name = "ConflictError";
  }
}
class PreconditionFailedError extends AppError {
  constructor(message, details) {
    super(412, "VERSION_CONFLICT", message, details);
    this.name = "PreconditionFailedError";
  }
}
class NotFoundError extends AppError {
  constructor(message, code = "NOT_FOUND") {
    super(404, code, message);
    this.name = "NotFoundError";
  }
}
class ValidationError extends AppError {
  constructor(message, details) {
    super(422, "VALIDATION_ERROR", message, details);
    this.name = "ValidationError";
  }
}
class TransientTransactionError extends Error {
  errorLabels = ["TransientTransactionError"];
  constructor(message = "Transient write conflict; transaction must retry") {
    super(message);
    this.name = "TransientTransactionError";
  }
}
function isTransientError(err) {
  if (!err || typeof err !== "object") return false;
  const candidate = err;
  if (typeof candidate.hasErrorLabel === "function") {
    return candidate.hasErrorLabel("TransientTransactionError") || candidate.hasErrorLabel("UnknownTransactionCommitResult");
  }
  if (Array.isArray(candidate.errorLabels)) {
    return candidate.errorLabels.includes("TransientTransactionError") || candidate.errorLabels.includes("UnknownTransactionCommitResult");
  }
  return candidate.code === 112 || candidate.code === 24;
}
function isDuplicateKeyError(err) {
  if (!err || typeof err !== "object") return false;
  const candidate = err;
  return candidate.code === 11e3 || candidate.code === "DUPLICATE_KEY";
}
export {
  AppError,
  ConflictError,
  NotFoundError,
  PreconditionFailedError,
  TransientTransactionError,
  ValidationError,
  isDuplicateKeyError,
  isTransientError
};
