'use strict';

/**
 * Per-user Server-Sent Events (SSE) hub for live sync across tabs, Electron, and MCP.
 */
function createSseHub() {
  const clientsByUser = new Map();
  const userStates = new Map();

  function stateFor(userId) {
    let state = userStates.get(userId);
    if (!state) {
      state = { generation: 0, pending: 0 };
      userStates.set(userId, state);
    }
    return state;
  }

  function beginSubscription(userId) {
    const state = stateFor(userId);
    state.pending += 1;
    return { userId, state, generation: state.generation };
  }

  function clearIdleState(userId, state) {
    const clients = clientsByUser.get(userId);
    if (userStates.get(userId) === state && state.pending === 0 && (!clients || clients.size === 0)) {
      userStates.delete(userId);
    }
  }

  function finishSubscription(subscription) {
    subscription.state.pending -= 1;
    clearIdleState(subscription.userId, subscription.state);
  }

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

  function subscribe(req, res, userId, clientId = '', subscription = null) {
    const state = subscription?.state || stateFor(userId);
    if (subscription && (userStates.get(userId) !== state || subscription.generation !== state.generation)) return false;
    if (req.aborted || req.destroyed || res.destroyed || res.writableEnded) {
      if (!subscription) clearIdleState(userId, state);
      return false;
    }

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
      if (set.size === 0 && clientsByUser.get(userId) === set) clientsByUser.delete(userId);
      clearIdleState(userId, state);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    return true;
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
    const state = userStates.get(userId);
    if (state) state.generation += 1;
    const clients = clientsByUser.get(userId);
    if (clients) {
      clientsByUser.delete(userId);
      for (const entry of clients) {
        try { entry.res.end(); } catch {}
      }
    }
    if (state) clearIdleState(userId, state);
  }

  function close() {
    clearInterval(heartbeat);
    for (const set of clientsByUser.values()) {
      for (const entry of set) {
        try { entry.res.end(); } catch {}
      }
    }
    clientsByUser.clear();
    userStates.clear();
  }

  return { subscribe, broadcast, broadcastAll, beginSubscription, finishSubscription, closeUser, close };
}

module.exports = { createSseHub };
