'use strict';

/**
 * Per-user Server-Sent Events (SSE) hub for live sync across tabs, Electron, and MCP.
 */
function createSseHub() {
  const clientsByUser = new Map();

  const heartbeat = setInterval(() => {
    for (const clients of clientsByUser.values()) {
      for (const entry of clients) {
        try {
          entry.res.write(': ping\n\n');
        } catch {}
      }
    }
  }, 25000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  function subscribe(req, res, userId, clientId = '') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ clientId })}\n\n`);

    const entry = { res, clientId };
    let set = clientsByUser.get(userId);
    if (!set) {
      set = new Set();
      clientsByUser.set(userId, set);
    }
    set.add(entry);

    const cleanup = () => {
      set.delete(entry);
      if (set.size === 0) clientsByUser.delete(userId);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
  }

  function broadcast(userId, event, payload = {}, excludeClientId = '') {
    const set = clientsByUser.get(userId);
    if (!set || set.size === 0) return;
    const msg = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const entry of set) {
      if (excludeClientId && entry.clientId === excludeClientId) continue;
      try {
        entry.res.write(msg);
      } catch {}
    }
  }

  function broadcastAll(event, payload = {}, excludeClientId = '') {
    for (const userId of clientsByUser.keys()) broadcast(userId, event, payload, excludeClientId);
  }

  function closeUser(userId) {
    const clients = clientsByUser.get(userId);
    if (!clients) return;
    clientsByUser.delete(userId);
    for (const entry of clients) {
      try { entry.res.end(); } catch {}
    }
  }

  function close() {
    clearInterval(heartbeat);
    for (const set of clientsByUser.values()) {
      for (const entry of set) {
        try { entry.res.end(); } catch {}
      }
    }
    clientsByUser.clear();
  }

  return { subscribe, broadcast, broadcastAll, closeUser, close };
}

module.exports = { createSseHub };
