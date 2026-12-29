'use strict';

/** MCP project workflow and collaboration tool definitions. */

const { LISTS } = require('../client');

const PROJECT_WORKFLOW_TOOL_DEFINITIONS = [
  {
    name: 'reopen_project',
    description: 'Reopen a completed/archived project (owner only).',
    inputSchema: {
      type: 'object',
      properties: { project_id: { type: 'string' } },
      required: ['project_id'],
    },
  },
  {
    name: 'archive_project',
    description: 'Archive a project (owner only).',
    inputSchema: {
      type: 'object',
      properties: { project_id: { type: 'string' } },
      required: ['project_id'],
    },
  },
  {
    name: 'get_project_history',
    description: 'Change history of a project (revisions, diffs for name/color/icon/description/status, page index changes).',
    inputSchema: {
      type: 'object',
      properties: { project_id: { type: 'string' } },
      required: ['project_id'],
    },
  },
  {
    name: 'add_project_comment',
    description: 'Add a project comment (any current project member, including viewers).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        text: { type: 'string' },
      },
      required: ['project_id', 'text'],
    },
  },
  {
    name: 'update_project_comment',
    description: 'Edit your own project comment (requires current owner/editor access).',
    inputSchema: {
      type: 'object',
      properties: {
        comment_id: { type: 'string', description: 'Kommentar-ID (pc_...)' },
        text: { type: 'string' },
      },
      required: ['comment_id', 'text'],
    },
  },
  {
    name: 'delete_project_comment',
    description: 'Delete your own project comment (requires current owner/editor access).',
    inputSchema: {
      type: 'object',
      properties: { comment_id: { type: 'string' } },
      required: ['comment_id'],
    },
  },
  {
    name: 'list_project_members',
    description: 'List project members with roles (owner/editor/viewer).',
    inputSchema: {
      type: 'object',
      properties: { project_id: { type: 'string' } },
      required: ['project_id'],
    },
  },
  {
    name: 'add_project_member',
    description: 'Add a member by username (owner only). Roles: owner/editor/viewer.',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        username: { type: 'string', description: 'Benutzername des hinzuzufügenden Kontos' },
        role: { type: 'string', enum: ['owner', 'editor', 'viewer'], description: 'Standard: editor' },
      },
      required: ['project_id', 'username'],
    },
  },
  {
    name: 'update_project_member',
    description: 'Change a member role (owner only; last owner cannot be demoted).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        user_id: { type: 'string', description: 'User-ID aus list_project_members' },
        role: { type: 'string', enum: ['owner', 'editor', 'viewer'] },
      },
      required: ['project_id', 'user_id', 'role'],
    },
  },
  {
    name: 'remove_project_member',
    description: 'Remove a member (owner only; last owner and members owning tasks are protected).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        user_id: { type: 'string', description: 'User-ID aus list_project_members' },
      },
      required: ['project_id', 'user_id'],
    },
  },
  {
    name: 'list_share_candidates',
    description: 'Active users not yet in the project, for sharing (owner only).',
    inputSchema: {
      type: 'object',
      properties: { project_id: { type: 'string' } },
      required: ['project_id'],
    },
  },
  {
    name: 'delete_page',
    description: 'Delete a project page (owner or editor).',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Seiten-ID (pg_...)' } },
      required: ['id'],
    },
  },
  {
    name: 'reorder_pages',
    description: 'Reorder project pages by page IDs in the desired order (owner or editor).',
    inputSchema: {
      type: 'object',
      properties: {
        project_id: { type: 'string' },
        ids: { type: 'array', items: { type: 'string' }, description: 'Seiten-IDs in gewünschter Reihenfolge' },
      },
      required: ['project_id', 'ids'],
    },
  },
];

module.exports = { PROJECT_WORKFLOW_TOOL_DEFINITIONS };
