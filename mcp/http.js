'use strict';

const { Server } = require('@modelcontextprotocol/sdk/server');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { readJsonBody } = require('../server/http');
const { TOOLS, handleToolCall } = require('./tools');
const { createApiClient } = require('./client');
const pkg = require('../package.json');

/**
 * Remote MCP endpoint (Streamable HTTP, stateless POST).
 *
 * Each request is authenticated by the app before reaching this handler. The
 * raw bearer token is used only to create a per-user API client; it is never
 * stored or logged. This keeps MCP on the same REST/store boundary as the UI.
 */
function createMcpHttpRoutes({ internalApiBase, onToolCall } = {}) {
  function jsonRpcError(res, status, code, message) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }));
  }

  async function handle({ req, res, method, pathname, user, rawToken }) {
    if (pathname !== '/mcp') return false;

    if (method !== 'POST') {
      res.setHeader('Allow', 'POST');
      jsonRpcError(res, 405, -32000, 'Method not allowed. Use POST /mcp.');
      return true;
    }

    const body = await readJsonBody(req, 1024 * 1024);
    const apiClient = createApiClient({ baseUrl: internalApiBase(), token: rawToken });

    const server = new Server(
      { name: 'ledgerhearth', version: pkg.version },
      { capabilities: { tools: {} } }
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params || {};
      try {
        if (onToolCall) onToolCall({ user, name });
        return await handleToolCall(name, args || {}, apiClient.api);
      } catch (e) {
        return {
          content: [{ type: 'text', text: 'Fehler: ' + e.message }],
          isError: true,
        };
      }
    });

    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on('close', () => {
      Promise.resolve(transport.close()).catch(() => {});
      Promise.resolve(server.close()).catch(() => {});
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, body);
    return true;
  }

  return { handle };
}

module.exports = { createMcpHttpRoutes };
