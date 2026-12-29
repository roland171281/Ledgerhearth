'use strict';

/** MCP tool registry and dispatcher facade. */

const { TASK_DIARY_TOOL_DEFINITIONS } = require('./tools/task-diary-tool-definitions');
const { PROJECT_PAGE_TOOL_DEFINITIONS } = require('./tools/project-page-tool-definitions');
const { PROJECT_WORKFLOW_TOOL_DEFINITIONS } = require('./tools/project-workflow-tool-definitions');
const { SEARCH_TOOL_DEFINITIONS } = require('./tools/search-tool-definition');
const { taskLine, projectLine } = require('./tools/helpers');
const { handleToolCall } = require('./tools/handlers');

const TOOLS = [...TASK_DIARY_TOOL_DEFINITIONS, ...PROJECT_PAGE_TOOL_DEFINITIONS, ...PROJECT_WORKFLOW_TOOL_DEFINITIONS, ...SEARCH_TOOL_DEFINITIONS];

module.exports = { TOOLS, handleToolCall, taskLine, projectLine };
