'use strict';

const { ERROR_CODES, HttpError } = require('./errors');

/** Sends a JSON response with no-store caching. */
function sendJson(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

/** Sends `{ error, code }`: `error` stays human-readable, `code` is stable for i18n. */
function sendError(res, status, code, message, extraHeaders = {}) {
  return sendJson(res, status, { error: message || code, code }, extraHeaders);
}

/** Security headers applied to every response (static assets included). */
function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
}

/** Reads and parses a JSON request body with a hard size limit. */
function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new HttpError(413, ERROR_CODES.PAYLOAD_TOO_LARGE, 'Anfrage zu groß'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new HttpError(400, ERROR_CODES.INVALID_JSON, 'Ungültiges JSON'));
      }
    });
    req.on('error', reject);
  });
}

/** Decodes a path parameter captured by a route regex. */
function decodeParam(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new HttpError(400, ERROR_CODES.VALIDATION_ERROR, 'Ungültiger URL-Parameter');
  }
}

module.exports = { sendJson, sendError, applySecurityHeaders, readJsonBody, decodeParam };
