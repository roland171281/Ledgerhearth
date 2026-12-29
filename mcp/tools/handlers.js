'use strict';

/** MCP tool dispatcher: task cases + project handlers. */

const { api: defaultApi } = require('../client');
const { handleTaskTool } = require('./task-tool-handlers');
const { handleDiaryHistoryTool } = require('./diary-history-tool-handlers');
const { handle_tool_cases_3 } = require('./tool-cases-3');
const { handleProjectTool } = require('./project-handlers');
const { handleSearchKnowledge } = require('./search-handler');

async function handleToolCall(name, args, apiClient = defaultApi) {
  const api = apiClient;
  args = args || {};
  const out = (s) => ({ content: [{ type: 'text', text: s }] });
  if (name === 'search_knowledge') return handleSearchKnowledge(args, api);
  const result = await handleTaskTool(name, api, args, out)
    || await handleDiaryHistoryTool(name, api, args, out)
    || await handle_tool_cases_3(name, api, args, out);
  if (result) return result;
  const projectResult = await handleProjectTool(name, args, api);
  if (projectResult) return projectResult;
  throw new Error('Unbekanntes Tool: ' + name);
}

module.exports = { handleToolCall };
