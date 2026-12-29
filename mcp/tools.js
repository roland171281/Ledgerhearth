'use strict';

/** MCP tool registry and dispatcher facade. */

const { TOOLS_A } = require('./tools/definitions-a');
const { TOOLS_B } = require('./tools/definitions-b');
const { TOOLS_C } = require('./tools/definitions-c');
const { SEARCH_TOOL_DEFINITIONS } = require('./tools/search-tool-definition');
const { taskLine, projectLine } = require('./tools/helpers');
const { handleToolCall } = require('./tools/handlers');

const TOOLS = [...TOOLS_A, ...TOOLS_B, ...TOOLS_C, ...SEARCH_TOOL_DEFINITIONS];

module.exports = { TOOLS, handleToolCall, taskLine, projectLine };
