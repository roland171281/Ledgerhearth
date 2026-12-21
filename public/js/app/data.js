'use strict';

/**
 * App data loading, tag registry and search matching.
 */

/** Creates data helpers bound to mutable app state and API. */
export function createAppData(__ctx) {
  function matchesSearch(t, q) {
    const noteText = (t.note || '').replace(/<[^>]*>/g, ' ').toLowerCase();
    return (t.title || '').toLowerCase().includes(q) ||
      (t.tags || []).some((g) => g.toLowerCase().includes(q)) ||
      (t.waitingFor || '').toLowerCase().includes(q) ||
      noteText.includes(q);
  }
  
  /* ----- Tag management ----- */
  // Tag registry: known tags persist even when no task uses them anymore
  function registerTags(tags) {
    for (const g of tags || []) {
      if (!g) continue;
      if (!__ctx.data.tags.some((x) => x.toLowerCase() === g.toLowerCase())) __ctx.data.tags.push(g);
    }
  }
  
  function allTagCounts() {
    const map = new Map();
    for (const g of __ctx.data.tags || []) map.set(g, 0);
    for (const t of __ctx.data.tasks) {
      for (const g of t.tags || []) map.set(g, (map.get(g) || 0) + 1);
    }
    return [...map.entries()].map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }
  
  async function loadVersionLine() {
    try {
      const info = await __ctx.api.getVersion();
      const line = __ctx.$('#version-line');
      if (line) {
        const dbLabel = info.database === 'pg' ? 'PostgreSQL' : 'PGlite';
        line.textContent = `myTODOs v${info.appVersion} · __ctx.${dbLabel}`;
      }
    } catch {
      // The footer is decorative; a failed version request must not block the app.
    }
  }
  
  async function loadAllData() {
    __ctx.data = JSON.parse(await __ctx.api.load());
    if (!__ctx.data.days) __ctx.data.days = {};
    if (!__ctx.data.tags) __ctx.data.tags = [];
    if (!__ctx.data.projects) __ctx.data.projects = []; // older server without projects
    for (const t of __ctx.data.tasks) registerTags(t.tags);
    for (const t of __ctx.data.tasks) {
      if (t.working) {
        t.prevList = t.list === 'working' ? (t.prevList || 'backlog') : t.list;
        t.list = 'working';
        delete t.working;
      }
      if (t.done && t.list !== 'done') {
        t.prevList = t.list;
        t.list = 'done';
      }
    }
  }

  return { matchesSearch, registerTags, allTagCounts, loadVersionLine, loadAllData };
}
