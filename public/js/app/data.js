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
  function allTagCounts() {
    const map = new Map();
    for (const tag of __ctx.data.tags || []) map.set(tag.toLowerCase(), { tag, count: 0, registered: true });
    for (const t of __ctx.data.tasks) {
      for (const tag of t.tags || []) {
        const key = tag.toLowerCase();
        const current = map.get(key) || { tag, count: 0, registered: false };
        map.set(key, { ...current, count: current.count + 1 });
      }
    }
    return [...map.values()]
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }
  
  async function loadVersionLine() {
    try {
      const info = await __ctx.api.getVersion();
      const line = __ctx.$('#version-line');
      if (line) {
        const dbLabel = info.database === 'pg' ? 'PostgreSQL' : 'PGlite';
        line.textContent = `Ledgerhearth v${info.appVersion} · ${dbLabel}`;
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

  return { matchesSearch, allTagCounts, loadVersionLine, loadAllData };
}
