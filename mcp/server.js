'use strict';

const pkg = require('../package.json');
const { API_URL } = require('./client');
const { TOOLS, handleToolCall } = require('./tools');

/* ---------- MCP/JSON-RPC over stdio ---------- */
function reply(id, result) {
  if (id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
}
function replyError(id, code, message) {
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');
}

async function handleMessage(msg) {
  const { id, method, params } = msg || {};
  switch (method) {
    case 'initialize':
      reply(id, {
        protocolVersion: (params && params.protocolVersion) || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'ledgerhearth', version: pkg.version },
      });
      break;
    case 'notifications/initialized':
    case 'notifications/cancelled':
      break;
    case 'ping':
      reply(id, {});
      break;
    case 'tools/list':
      reply(id, { tools: TOOLS });
      break;
    case 'tools/call':
      try {
        reply(id, await handleToolCall(params.name, params.arguments || {}));
      } catch (e) {
        reply(id, { content: [{ type: 'text', text: 'Fehler: ' + e.message }], isError: true });
      }
      break;
    default:
      if (id !== undefined) replyError(id, -32601, 'Method not found: ' + method);
  }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    handleMessage(msg).catch((e) => {
      process.stderr.write('MCP-Fehler: ' + e.message + '\n');
    });
  }
});
process.stdin.on('end', () => process.exit(0));
process.stderr.write(`Ledgerhearth MCP server running (API: ${API_URL})\n`);
