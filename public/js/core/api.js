/* myTODOs – Browser/HTTP API bridge (ES module). */
export const api = (() => {
  'use strict';

  const CLIENT_ID = (() => {
    try {
      let id = sessionStorage.getItem('mytodos_client_id');
      if (!id) {
        id = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        sessionStorage.setItem('mytodos_client_id', id);
      }
      return id;
    } catch {
      return 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    }
  })();

  let eventSource = null;
  const changeListeners = new Set();

  async function request(method, url, body, opts = {}) {
    const headers = { 'X-Client-Id': CLIENT_ID, ...(opts.headers || {}) };
    let payload;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(url, {
      method,
      headers,
      body: payload,
      credentials: 'same-origin',
      keepalive: !!opts.keepalive,
      signal: opts.signal,
    });
    if (res.status === 401 && !opts.ignoreUnauthorized) {
      window.dispatchEvent(new CustomEvent('mytodos:auth-required'));
    }
    const text = await res.text();
    let json = {};
    if (text) {
      try { json = JSON.parse(text); } catch { json = { error: text }; }
    }
    if (!res.ok) {
      const err = new Error(json.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = json.code;
      throw err;
    }
    return json;
  }

  function connectEvents() {
    if (eventSource) return;
    eventSource = new EventSource(`/api/events?clientId=${encodeURIComponent(CLIENT_ID)}`);
    eventSource.addEventListener('data-changed', () => {
      for (const cb of changeListeners) cb();
    });
  }

  function disconnectEvents() {
    if (eventSource) {
      eventSource.close();
      eventSource = null;
    }
  }

  return {
    getVersion: () => request('GET', '/api/version', undefined, { ignoreUnauthorized: true }),
    getSession: () => request('GET', '/api/auth/session', undefined, { ignoreUnauthorized: true }),
    setupFirstUser: (username, password, displayName) =>
      request('POST', '/api/auth/setup', { username, password, displayName }, { ignoreUnauthorized: true }),
    login: (username, password) =>
      request('POST', '/api/auth/login', { username, password }, { ignoreUnauthorized: true }),
    logout: async () => {
      disconnectEvents();
      return request('POST', '/api/auth/logout', {}, { ignoreUnauthorized: true });
    },
    changePassword: (oldPassword, newPassword) =>
      request('POST', '/api/auth/password', { oldPassword, newPassword }),
    logoutAll: async () => {
      disconnectEvents();
      return request('POST', '/api/auth/logout-all', {});
    },
    updatePreferences: (patch) => request('PATCH', '/api/auth/preferences', patch),
    listTokens: () => request('GET', '/api/auth/tokens'),
    createToken: (label) => request('POST', '/api/auth/tokens', { label }),
    deleteToken: (id) => request('DELETE', `/api/auth/tokens/${encodeURIComponent(id)}`),

    // Admin-only user administration (cookie sessions only).
    listUsers: (opts = {}) => request('GET', '/api/admin/users' + (opts.includeDeleted ? '?includeDeleted=1' : '')),
    createUser: (user) => request('POST', '/api/admin/users', user),
    updateUser: (id, patch) => request('PATCH', `/api/admin/users/${encodeURIComponent(id)}`, patch),
    resetUserPassword: (id, password) =>
      request('POST', `/api/admin/users/${encodeURIComponent(id)}/password-reset`, { password }),
    revokeUserSessions: (id) =>
      request('POST', `/api/admin/users/${encodeURIComponent(id)}/sessions/revoke`, {}),
    listUserTokens: (id) => request('GET', `/api/admin/users/${encodeURIComponent(id)}/tokens`),
    revokeUserTokens: (id) =>
      request('POST', `/api/admin/users/${encodeURIComponent(id)}/tokens/revoke`, {}),
    deleteUser: (id) => request('DELETE', `/api/admin/users/${encodeURIComponent(id)}`),
    listAudit: (limit = 100) => request('GET', `/api/admin/audit?limit=${encodeURIComponent(limit)}`),
    getSystem: () => request('GET', '/api/admin/system'),
    checkUpdates: () => request('POST', '/api/admin/system/update-check', {}),
    startUpgrade: (body) => request('POST', '/api/admin/system/upgrade', body, {
      headers: { 'X-MyTODOS-Confirm': 'upgrade' },
    }),
    getUpgradeStatus: () => request('GET', '/api/admin/system/upgrade'),
    updateSystemSettings: (body) => request('PATCH', '/api/admin/system/settings', body),
    startBackup: (body) => request('POST', '/api/admin/system/backup', body, {
      headers: { 'X-MyTODOS-Confirm': 'backup' },
    }),
    getBackupStatus: () => request('GET', '/api/admin/system/backup'),

    load: async () => JSON.stringify(await request('GET', '/api/state')),
    save: async () => true, // Legacy-No-Op (Mutationen laufen granular)

    createTask: (task) => request('POST', '/api/tasks', task),
    patchTask: (id, patch, opts) => request('PATCH', `/api/tasks/${encodeURIComponent(id)}`, patch, opts),
    deleteTask: (id) => request('DELETE', `/api/tasks/${encodeURIComponent(id)}`),

    addSubtask: (taskId, sub) => request('POST', `/api/tasks/${encodeURIComponent(taskId)}/subtasks`, sub),
    patchSubtask: (subId, patch, opts) => request('PATCH', `/api/subtasks/${encodeURIComponent(subId)}`, patch, opts),
    deleteSubtask: (subId) => request('DELETE', `/api/subtasks/${encodeURIComponent(subId)}`),
    reorderSubtasks: (taskId, ids) => request('PUT', `/api/tasks/${encodeURIComponent(taskId)}/subtasks/reorder`, { ids }),

    addComment: (taskId, comment) => request('POST', `/api/tasks/${encodeURIComponent(taskId)}/comments`, comment),
    updateComment: (commentId, text) => request('PATCH', `/api/comments/${encodeURIComponent(commentId)}`, { text }),
    deleteComment: (commentId) => request('DELETE', `/api/comments/${encodeURIComponent(commentId)}`),

    setWork: (taskId, date, hours, opts) => request('PUT', `/api/tasks/${encodeURIComponent(taskId)}/work/${encodeURIComponent(date)}`, { hours }, opts),
    deleteWork: (taskId, date, opts) => request('DELETE', `/api/tasks/${encodeURIComponent(taskId)}/work/${encodeURIComponent(date)}`, undefined, opts),

    setDayNotes: (date, notes, opts) => request('PUT', `/api/days/${encodeURIComponent(date)}/notes`, { notes }, opts),
    addExtra: (date, extra) => request('POST', `/api/days/${encodeURIComponent(date)}/extras`, extra),
    patchExtra: (id, patch, opts) => request('PATCH', `/api/extras/${encodeURIComponent(id)}`, patch, opts),
    deleteExtra: (id) => request('DELETE', `/api/extras/${encodeURIComponent(id)}`),

    createTag: (name) => request('POST', '/api/tags', { name }),
    renameTag: (oldName, newName) => request('PATCH', `/api/tags/${encodeURIComponent(oldName)}`, { name: newName }),
    deleteTag: (name) => request('DELETE', `/api/tags/${encodeURIComponent(name)}`),

    createProject: (project) => request('POST', '/api/projects', project),
    patchProject: (id, patch) => request('PATCH', `/api/projects/${encodeURIComponent(id)}`, patch),
    deleteProject: (id) => request('DELETE', `/api/projects/${encodeURIComponent(id)}`),
    completeProject: (id) => request('POST', `/api/projects/${encodeURIComponent(id)}/complete`, {}),
    reopenProject: (id) => request('POST', `/api/projects/${encodeURIComponent(id)}/reopen`, {}),
    archiveProject: (id) => request('POST', `/api/projects/${encodeURIComponent(id)}/archive`, {}),
    addProjectComment: (id, comment) => request('POST', `/api/projects/${encodeURIComponent(id)}/comments`, comment),
    updateProjectComment: (commentId, text) => request('PATCH', `/api/project-comments/${encodeURIComponent(commentId)}`, { text }),
    deleteProjectComment: (commentId) => request('DELETE', `/api/project-comments/${encodeURIComponent(commentId)}`),
    getProjectHistory: (id) => request('GET', `/api/projects/${encodeURIComponent(id)}/history`),
    listProjectPages: (id) => request('GET', `/api/projects/${encodeURIComponent(id)}/pages`),
    createProjectPage: (id, page) => request('POST', `/api/projects/${encodeURIComponent(id)}/pages`, page),
    getProjectPage: (id) => request('GET', `/api/project-pages/${encodeURIComponent(id)}`),
    updateProjectPage: (id, patch) => request('PATCH', `/api/project-pages/${encodeURIComponent(id)}`, patch),
    deleteProjectPage: (id) => request('DELETE', `/api/project-pages/${encodeURIComponent(id)}`),
    reorderProjectPages: (id, ids) => request('PATCH', `/api/projects/${encodeURIComponent(id)}/pages/order`, { ids }),
    listProjectMembers: (id) => request('GET', `/api/projects/${encodeURIComponent(id)}/members`),
    listProjectShareCandidates: (id) => request('GET', `/api/projects/${encodeURIComponent(id)}/share-candidates`),
    addProjectMember: (id, member) => request('POST', `/api/projects/${encodeURIComponent(id)}/members`, member),
    updateProjectMember: (id, userId, role) => request('PATCH', `/api/projects/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, { role }),
    removeProjectMember: (id, userId) => request('DELETE', `/api/projects/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`),

    listLinkTargets: (q = '', limit = 30, types = 'task,project,project_page') => {
      const params = new URLSearchParams({ q, limit: String(limit), types });
      return request('GET', `/api/link-targets?${params}`);
    },
    resolveLinkTarget: (type, id) => request('GET', `/api/link-targets/resolve?${new URLSearchParams({ type, id })}`),
    getForwardLinks: (fromType, fromId) => request('GET', `/api/links?${new URLSearchParams({ fromType, fromId })}`),
    getBacklinks: (toType, toId) => request('GET', `/api/links/backlinks?${new URLSearchParams({ toType, toId })}`),
    searchContent: ({ q, types = null, projectId = null, limit = 20, offset = 0, signal } = {}) => {
      const params = new URLSearchParams({ q: String(q || ''), limit: String(limit), offset: String(offset) });
      if (types?.length) params.set('types', types.join(','));
      if (projectId) params.set('projectId', projectId);
      return request('GET', `/api/search?${params}`, undefined, { signal });
    },

    getTaskHistory: (taskId) => request('GET', `/api/tasks/${encodeURIComponent(taskId)}/history`),
    restoreTask: (taskId, selector) => request('POST', `/api/tasks/${encodeURIComponent(taskId)}/restore`,
      typeof selector === 'string' ? { historyId: selector } : { rev: selector }),
    listTrash: () => request('GET', '/api/trash'),
    purgeTask: (taskId) => request('DELETE', `/api/trash/${encodeURIComponent(taskId)}`),

    saveImage: async (mime, base64, filename, projectId = null, taskId = null) => {
      const res = await request('POST', '/api/attachments', { mime, base64, filename, projectId, taskId });
      return res.url;
    },

    // Image from clipboard (browser fallback; in Electron electronBridge.readClipboardImage takes over)
    readClipboardImage: async () => {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const type = item.types.find((t) => t.startsWith('image/'));
          if (!type) continue;
          const blob = await item.getType(type);
          const b64 = await new Promise((res) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result).split(',')[1]);
            r.readAsDataURL(blob);
          });
          return { mime: type, base64: b64, filename: `screenshot-${Date.now()}.${(type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, sig: String(b64.length) + ':' + b64.slice(-32) };
        }
      } catch {}
      return null;
    },

    connectEvents,
    disconnectEvents,
    onDataChanged: (cb) => {
      changeListeners.add(cb);
    },

    openExternal: (url) => {
      if (window.electronBridge && window.electronBridge.openExternal) {
        return window.electronBridge.openExternal(url);
      }
      if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    },
    setTitleBarOverlay: (opts) => {
      if (window.electronBridge && window.electronBridge.setTitleBarOverlay) {
        return window.electronBridge.setTitleBarOverlay(opts);
      }
      return Promise.resolve(false);
    },
    hasElectronBridge: () => !!window.electronBridge,
    configureServer: () => window.electronBridge?.openConnect?.(),
  };
})();

