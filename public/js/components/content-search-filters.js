'use strict';

/** Search filter badge definitions and exact-type count aggregation. */
export const CONTENT_SEARCH_FILTERS = [
  { id: 'all', label: 'Alle', types: null },
  { id: 'tasks', label: 'Aufgaben', types: ['task'] },
  { id: 'projects', label: 'Projekte', types: ['project'] },
  { id: 'pages', label: 'Seiten', types: ['project_page'] },
  { id: 'comments', label: 'Kommentare', types: ['comment', 'project_comment'] },
  { id: 'diary', label: 'Tagesnotizen', types: ['day_note'] },
];

/** Returns the result count represented by a badge. */
export function getContentFilterCount(filter, counts = {}) {
  const types = filter.types || Object.keys(counts);
  return types.reduce((total, type) => total + (Number(counts[type]) || 0), 0);
}
