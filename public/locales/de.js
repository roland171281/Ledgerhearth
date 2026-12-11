/*
 * German locale.
 *
 * German is the source language: dictionary keys are the German UI strings,
 * so a missing entry falls back to the key itself (see core/i18n.js).
 * Add entries here only when a German label should differ from its key.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.__MYTODOS_LOCALES = root.__MYTODOS_LOCALES || {}).de = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  return {
    'Tagesansicht': 'Tag',
  };
});
