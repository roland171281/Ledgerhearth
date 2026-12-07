'use strict';

/**
 * Stable machine-readable API error codes.
 *
 * Clients map these codes to localized messages (i18n). The human-readable
 * `message` is still sent for backwards compatibility with older clients.
 */
const ERROR_CODES = Object.freeze({
  AUTH_REQUIRED: 'AUTH_REQUIRED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  SETUP_ALREADY_DONE: 'SETUP_ALREADY_DONE',
  RATE_LIMITED: 'RATE_LIMITED',
  NOT_FOUND: 'NOT_FOUND',
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE',
  PAYLOAD_TOO_LARGE: 'PAYLOAD_TOO_LARGE',
  INVALID_JSON: 'INVALID_JSON',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
});

/**
 * Structured HTTP error carrying a stable `code` next to the HTTP status.
 *
 * Usage: `throw new HttpError(404, ERROR_CODES.NOT_FOUND, 'Aufgabe nicht gefunden')`
 */
class HttpError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

module.exports = { ERROR_CODES, HttpError };
