// Error shape of Section 10: {"error":{"code":"SLOT_TAKEN","message":"..."}}

export class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (message, extra) => new AppError(400, 'INVALID_INPUT', message, extra);
export const unauthorized = (message = 'Please log in.', code = 'UNAUTHORIZED') =>
  new AppError(401, code, message);
export const forbidden = (message = 'You do not have access to this.', code = 'FORBIDDEN') =>
  new AppError(403, code, message);
export const notFound = (message = 'Not found.') => new AppError(404, 'NOT_FOUND', message);
export const conflict = (code, message) => new AppError(409, code, message);
export const unprocessable = (code, message, extra) => new AppError(422, code, message, extra);
export const tooMany = (message, code = 'TOO_MANY_REQUESTS') => new AppError(429, code, message);
export const serviceDown = (message, code = 'SERVICE_UNAVAILABLE', status = 503) =>
  new AppError(status, code, message);

export const SLOT_TAKEN_MESSAGE = 'This time was just taken. Please choose another.';
export const slotTaken = () => conflict('SLOT_TAKEN', SLOT_TAKEN_MESSAGE);

export function isDuplicateKey(err, field) {
  if (!err || err.code !== 11000) return false;
  if (!field) return true;
  const keys = Object.keys(err.keyPattern || err.keyValue || {});
  return keys.includes(field);
}
