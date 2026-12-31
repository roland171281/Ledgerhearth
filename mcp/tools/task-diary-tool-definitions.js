'use strict';

/** MCP task and diary tool definitions. */

const { LISTS } = require('../client');

const TASK_DIARY_TOOL_DEFINITIONS = [
  {
    name: 'get_today',
    description: 'Read the HEUTE cockpit groups for today (overdue, due today, working, worked today).',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'update_comment',
    description: 'Edit a journal comment.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Kommentar-ID' },
        text: { type: 'string', description: 'Neuer Kommentar-Text' },
      },
      required: ['id', 'text'],
    },
  },
  {
    name: 'list_tasks',
    description: 'Aufgaben auflisten. Filterbar nach Liste (inbox/working/backlog/waiting), Tag, Textsuche (Titel+Notiz) und Status.',
    inputSchema: {
      type: 'object',
      properties: {
        list: { type: 'string', enum: LISTS, description: 'Nur diese Liste (done = erledigte)' },
        tag: { type: 'string', description: 'Nur Aufgaben mit diesem Tag' },
        search: { type: 'string', description: 'Textsuche in Titel und Notiz' },
        include_done: { type: 'boolean', description: 'Erledigte mit anzeigen (Standard: nein)' },
        limit: { type: 'number', description: 'Max. Anzahl (Standard 50)' },
      },
    },
  },
  {
    name: 'get_task',
    description: 'Read a task in full (incl. note HTML, tags, priority, workdays, subtasks).',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'add_subtask',
    description: 'Add a subtask to a task (one level, with its own checkbox).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        title: { type: 'string' },
        note: { type: 'string', description: 'Optionale Notiz (HTML) der Unteraufgabe' },
      },
      required: ['id', 'title'],
    },
  },
  {
    name: 'set_subtask',
    description: 'Check/uncheck a subtask or change title/note.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        subtask_id: { type: 'string' },
        done: { type: 'boolean' },
        title: { type: 'string' },
        note: { type: 'string' },
      },
      required: ['id', 'subtask_id'],
    },
  },
  {
    name: 'delete_subtask',
    description: 'Delete a subtask.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        subtask_id: { type: 'string' },
      },
      required: ['id', 'subtask_id'],
    },
  },
  {
    name: 'list_subtasks',
    description: 'Unteraufgaben einer Aufgabe auflisten.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Aufgaben-ID' } }, required: ['id'] },
  },
  {
    name: 'create_task',
    description: 'Neue Aufgabe anlegen.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        list: { type: 'string', enum: LISTS, description: 'Standard: inbox' },
        tags: { type: 'array', items: { type: 'string' } },
        priority: { type: 'number', description: '1 (kritisch) bis 5 (niedrig), Standard 5' },
        note: { type: 'string', description: 'Beschreibung (HTML)' },
        due: { type: 'string', description: 'Due date YYYY-MM-DD' },
        waiting_for: { type: 'string', description: 'Person/Firma bei Liste waiting' },
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'Update a task (only provided fields are changed).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string' },
        list: { type: 'string', enum: LISTS },
        tags: { type: 'array', items: { type: 'string' } },
        priority: { type: 'number' },
        note: { type: 'string' },
        due: { type: 'string' },
        waiting_for: { type: 'string' },
        done: { type: 'boolean' },
      },
      required: ['id'],
    },
  },
  {
    name: 'delete_task',
    description: 'Delete a task.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'start_work',
    description: 'Aufgabe nach WORKING ON schieben (merkt Herkunft) und heutigen Arbeitstag setzen.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'stop_work',
    description: 'Move task from WORKING ON back to its origin list.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'log_work',
    description: 'Set or remove a workday (default: today) and optional worked hours for a task.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' },
        hours: { type: 'number', description: 'Hours worked that day (e.g. 1.5; 0 = remove)' },
        remove: { type: 'boolean', description: 'true = Tag entfernen' },
      },
      required: ['id'],
    },
  },
  {
    name: 'add_comment',
    description: 'Add a comment to a task (appears with date/time in the task journal).',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        text: { type: 'string' },
      },
      required: ['id', 'text'],
    },
  },
  {
    name: 'delete_comment',
    description: 'Delete a task comment.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Aufgaben-ID' },
        comment_id: { type: 'string' },
      },
      required: ['id', 'comment_id'],
    },
  },
  {
    name: 'log_extra',
    description: 'Record misc work without a task for a day (e.g. "SCRUM RETRO", 1 h).',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' },
        title: { type: 'string' },
        hours: { type: 'number', description: 'Stunden (Standard: 0)' },
      },
      required: ['title'],
    },
  },
  {
    name: 'list_tags',
    description: 'List all known tags from the tag registry with usage count.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_days',
    description: 'Journal overview of the last N days (done/worked tasks, hours, note indicator).',
    inputSchema: {
      type: 'object',
      properties: { days: { type: 'number', description: 'Anzahl Tage (Standard: 10)' } },
    },
  },
  {
    name: 'get_day',
    description: 'Read daily report (done, worked, misc, notes, comments) for a date.',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' } },
    },
  },
  {
    name: 'set_day_notes',
    description: 'Set journal notes (HTML) for a date.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD (Standard: heute)' },
        html: { type: 'string' },
      },
      required: ['html'],
    },
  },
  {
    name: 'get_task_history',
    description: 'Fetch change history (revisions, field diffs, old states) of a task.',
    inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
  },
  {
    name: 'restore_task',
    description: 'Restore one selected revision by historyId or caller-scoped legacy rev. Deleted tasks require the current trash record selector.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        historyId: { type: 'string', description: 'Stabile ID aus get_task_history (bevorzugt)' },
        rev: { type: 'number', description: 'Legacy, actor-scoped revision number' },
      },
      required: ['id'],
    },
  },
];

module.exports = { TASK_DIARY_TOOL_DEFINITIONS };
