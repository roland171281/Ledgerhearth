'use strict';

/** MCP tool registry and dispatcher facade. */

const { TASK_DIARY_TOOL_DEFINITIONS } = require('./tools/task-diary-tool-definitions');
const { TOOLS_B } = require('./tools/definitions-b');
const { TOOLS_C } = require('./tools/definitions-c');
const { SEARCH_TOOL_DEFINITIONS } = require('./tools/search-tool-definition');
const { taskLine, projectLine } = require('./tools/helpers');
const { handleToolCall } = require('./tools/handlers');

const TOOLS = [...TASK_DIARY_TOOL_DEFINITIONS, ...TOOLS_B, ...TOOLS_C, ...SEARCH_TOOL_DEFINITIONS];

module.exports = { TOOLS, handleToolCall, taskLine, projectLine };
