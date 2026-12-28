export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = 'CONFLICT', details?: Record<string, unknown>) {
    super(409, code, message, details);
    this.name = 'ConflictError';
  }
}

export class PreconditionFailedError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(412, 'VERSION_CONFLICT', message, details);
    this.name = 'PreconditionFailedError';
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, code = 'NOT_FOUND') {
    super(404, code, message);
    this.name = 'NotFoundError';
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(422, 'VALIDATION_ERROR', message, details);
    this.name = 'ValidationError';
  }
}

export class TransientTransactionError extends Error {
  public readonly errorLabels = ['TransientTransactionError'];

  constructor(message = 'Transient write conflict; transaction must retry') {
    super(message);
    this.name = 'TransientTransactionError';
  }
}

export function isTransientError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { errorLabels?: string[]; hasErrorLabel?: (label: string) => boolean; code?: number };
  if (typeof candidate.hasErrorLabel === 'function') {
    return (
      candidate.hasErrorLabel('TransientTransactionError') ||
      candidate.hasErrorLabel('UnknownTransactionCommitResult')
    );
  }
  if (Array.isArray(candidate.errorLabels)) {
    return (
      candidate.errorLabels.includes('TransientTransactionError') ||
      candidate.errorLabels.includes('UnknownTransactionCommitResult')
    );
  }
  // MongoDB WriteConflict (112) or LockTimeout (24)
  return candidate.code === 112 || candidate.code === 24;
}

export function isDuplicateKeyError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { code?: number | string };
  return candidate.code === 11000 || candidate.code === 'DUPLICATE_KEY';
}
