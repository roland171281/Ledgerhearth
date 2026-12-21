'use strict';

/** MCP project/page tool handlers. */

const { LISTS, LIST_NAMES, todayStr, localDateStr, normTags, api: defaultApi } = require('../client');
const { normalizeDoc, htmlToDoc, docToHtml, markdownToDoc, docToMarkdown } = require('../../server/services/documents');

const { projectLine, projectMetaLines } = require('./helpers');

async function handleProjectTool(name, args, api) {
  const out = (s) => ({ content: [{ type: 'text', text: s }] });
  const pid = () => {
    if (!args.project_id) throw new Error('project_id fehlt');
    return encodeURIComponent(String(args.project_id));
  };

  switch (name) {
    case 'create_project': {
      const body = { name: String(args.name || '').trim() };
      if (!body.name) throw new Error('name fehlt');
      if (args.description !== undefined) body.description = String(args.description);
      if (args.color !== undefined) body.color = String(args.color);
      if (args.icon !== undefined) body.icon = String(args.icon);
      const p = await api('POST', '/api/projects', body);
      const lines = ['Angelegt: ' + projectLine(p), '', ...projectMetaLines(p)];
      if (p.description) {
        const desc = String(p.description).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        lines.push('', 'Beschreibung: ' + (desc || '—'));
      }
      return out(lines.join('\n'));
    }

    case 'get_project': {
      const p = await api('GET', `/api/projects/${pid()}`);
      const lines = [...projectMetaLines(p)];
      const desc = String(p.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
      lines.push('', 'Beschreibung: ' + (desc || '—'));
      if ((p.members || []).length) {
        lines.push('', 'Mitglieder:');
        for (const m of p.members) {
          lines.push(`  - [${m.id}] ${m.displayName || m.username} (${m.role})`);
        }
      }
      return out(lines.join('\n'));
    }

    case 'update_project': {
      const body = {};
      if (args.name !== undefined) body.name = String(args.name);
      if (args.description !== undefined) body.description = String(args.description);
      if (args.color !== undefined) body.color = String(args.color);
      if (args.icon !== undefined) body.icon = String(args.icon);
      if (!Object.keys(body).length) throw new Error('Mindestens ein Feld angeben (name, description, color, icon)');
      const p = await api('PATCH', `/api/projects/${pid()}`, body);
      const lines = ['Aktualisiert: ' + projectLine(p), '', ...projectMetaLines(p)];
      if (p.description) {
        const desc = String(p.description).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
        lines.push('', 'Beschreibung: ' + (desc || '—'));
      }
      return out(lines.join('\n'));
    }

    case 'delete_project': {
      const info = await api('DELETE', `/api/projects/${pid()}`);
      return out(`Projekt gelöscht: ${args.project_id} (offen=${info.openCount ?? 0}, gesamt=${info.totalCount ?? 0})`);
    }

    case 'complete_project': {
      const r = await api('POST', `/api/projects/${pid()}/complete`);
      if (r && r.project) return out('Abgeschlossen: ' + projectLine(r.project));
      return out('Abgeschlossen: ' + projectLine(r));
    }

    case 'reopen_project': {
      const p = await api('POST', `/api/projects/${pid()}/reopen`);
      return out('Wieder geöffnet: ' + projectLine(p));
    }

    case 'archive_project': {
      const p = await api('POST', `/api/projects/${pid()}/archive`);
      return out('Archiviert: ' + projectLine(p));
    }

    case 'get_project_history': {
      const { history } = await api('GET', `/api/projects/${pid()}/history`);
      if (!history.length) return out('Keine Historie vorhanden.');
      const lines = history.map((h) => {
        const fields = Object.keys(h.changes || {}).join(', ');
        return `#${h.rev}  ${h.changedAt || ''}  [${h.actor || '?'}]  ${h.action} (${fields})`;
      });
      return out(`${history.length} Einträge:\n${lines.join('\n')}`);
    }

    case 'add_project_comment': {
      const text = String(args.text || '').trim();
      if (!text) throw new Error('Leerer Kommentar');
      const c = await api('POST', `/api/projects/${pid()}/comments`, { text });
      return out(`Kommentar angelegt: [${c.id}] ${c.text}`);
    }

    case 'update_project_comment': {
      const text = String(args.text || '').trim();
      if (!text) throw new Error('Leerer Kommentar');
      const c = await api('PATCH', `/api/project-comments/${encodeURIComponent(String(args.comment_id))}`, { text });
      return out(`Kommentar aktualisiert: [${c.id}] ${c.text}`);
    }

    case 'delete_project_comment': {
      await api('DELETE', `/api/project-comments/${encodeURIComponent(String(args.comment_id))}`);
      return out('Kommentar gelöscht.');
    }

    case 'list_project_members': {
      const { members } = await api('GET', `/api/projects/${pid()}/members`);
      if (!members.length) return out('Keine Mitglieder.');
      const lines = members.map((m) => `[${m.id}] ${m.displayName || m.username}  (${m.role})${m.username ? '  @' + m.username : ''}`);
      return out(`${members.length} Mitglied(er):\n${lines.join('\n')}`);
    }

    case 'add_project_member': {
      const username = String(args.username || '').trim();
      if (!username) throw new Error('username fehlt');
      const m = await api('POST', `/api/projects/${pid()}/members`, {
        username,
        role: ['owner', 'editor', 'viewer'].includes(args.role) ? args.role : 'editor',
      });
      return out(`Mitglied hinzugefügt: [${m.id}] ${m.displayName || m.username} (${m.role})`);
    }

    case 'update_project_member': {
      if (!args.user_id) throw new Error('user_id fehlt');
      const m = await api('PATCH', `/api/projects/${pid()}/members/${encodeURIComponent(String(args.user_id))}`, {
        role: args.role,
      });
      return out(`Rolle geändert: [${m.id}] ${m.displayName || m.username} → ${m.role}`);
    }

    case 'remove_project_member': {
      if (!args.user_id) throw new Error('user_id fehlt');
      await api('DELETE', `/api/projects/${pid()}/members/${encodeURIComponent(String(args.user_id))}`);
      return out('Mitglied entfernt.');
    }

    case 'list_share_candidates': {
      const { candidates } = await api('GET', `/api/projects/${pid()}/share-candidates`);
      if (!candidates.length) return out('Keine weiteren Benutzer verfügbar.');
      const lines = candidates.map((c) => `[${c.id}] ${c.displayName || c.username}${c.username ? '  @' + c.username : ''}`);
      return out(`${candidates.length} Kandidat(en):\n${lines.join('\n')}`);
    }

    case 'delete_page': {
      if (!args.id) throw new Error('id fehlt');
      await api('DELETE', `/api/project-pages/${encodeURIComponent(String(args.id))}`);
      return out('Seite gelöscht: ' + args.id);
    }

    case 'reorder_pages': {
      if (!args.ids || !Array.isArray(args.ids)) throw new Error('ids (Array) fehlt');
      const { pages } = await api('PATCH', `/api/projects/${pid()}/pages/order`, { ids: args.ids.map(String) });
      const lines = pages.map((p, i) => `${i + 1}. [${p.id}] ${p.title || '(ohne Titel)'}`);
      return out(`${pages.length} Seite(n) neu sortiert:\n${lines.join('\n')}`);
    }

    default:
      return null;
  }
}

module.exports = { handleProjectTool };
