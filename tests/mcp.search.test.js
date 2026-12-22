'use strict';

/** MCP dispatcher coverage for the permission-aware search tool. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { TOOLS, handleToolCall } = require('../mcp/tools');

test('MCP search_knowledge calls the shared REST API with filters and formats results', async () => {
  const tool = TOOLS.find((item) => item.name === 'search_knowledge');
  assert.ok(tool);
  let request;
  const api = async (method, path) => {
    request = { method, path };
    return { results: [{ id: 'page-1', type: 'project_page', title: 'Guide', snippet: 'safe text', projectName: 'Docs' }] };
  };
  const text = await handleToolCall('search_knowledge', {
    query: 'guide', types: ['project_page'], project_id: 'p-1', limit: 3,
  }, api);
  assert.equal(request.method, 'GET');
  assert.equal(request.path, '/api/search?q=guide&types=project_page&projectId=p-1&limit=3');
  assert.match(text.content[0].text, /untrusted|nicht vertrauenswürdige/i);
  assert.match(text.content[0].text, /\[project_page\] Guide · Docs \(ID: page-1\)/);

  const json = await handleToolCall('search_knowledge', { query: 'guide', format: 'json' }, api);
  assert.deepEqual(JSON.parse(json.content[0].text).results[0], {
    id: 'page-1', type: 'project_page', title: 'Guide', snippet: 'safe text', projectName: 'Docs',
  });
});
