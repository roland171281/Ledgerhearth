'use strict';

/** Authenticated REST endpoint for unified content search. */
const { ERROR_CODES } = require('../errors');
const { sendJson, sendError } = require('../http');
const { SEARCH_TYPES } = require('../repositories/search-repo');

/** Authenticated full text search across tasks, notes, projects, and comments. */
function createSearchRoutes({ store }) {
  async function handle({ res, method, pathname, url, userId }) {
    if (method !== 'GET' || pathname !== '/api/search') return false;

    const q = String(url.searchParams.get('q') || '').trim();
    if (!q || q.length > 200) {
      sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'Suchbegriff muss 1 bis 200 Zeichen lang sein');
      return true;
    }
    const rawTypes = String(url.searchParams.get('types') || '').trim();
    const types = rawTypes ? rawTypes.split(',').map((type) => type.trim()).filter(Boolean) : null;
    if (types && types.some((type) => !SEARCH_TYPES.includes(type))) {
      sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'Ungültiger Suchtyp');
      return true;
    }
    const projectId = url.searchParams.get('projectId') || null;
    if (projectId && projectId.length > 200) {
      sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'Projekt-ID ist ungültig');
      return true;
    }
    const limit = parseBoundedInteger(url.searchParams.get('limit'), 20, 1, 50);
    const offset = parseBoundedInteger(url.searchParams.get('offset'), 0, 0, 100000);
    if (limit === null || offset === null) {
      sendError(res, 400, ERROR_CODES.VALIDATION_ERROR, 'Ungültiger Suchbereich');
      return true;
    }

    const search = await store.searchDocuments(userId, {
      q, types, projectId, limit, offset,
    });
    sendJson(res, 200, search);
    return true;
  }

  return { handle };
}

function parseBoundedInteger(value, fallback, min, max) {
  if (value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

module.exports = { createSearchRoutes };
