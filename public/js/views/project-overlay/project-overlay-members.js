'use strict';

/** Renders project member identities and the member management panel. */
export function installProjectOverlayMembers(__ctx) {
    function initials(name) {
      return String(name || '?').trim().split(/\s+/).map((x) => x[0] || '').slice(0, 2).join('').toUpperCase();
    }

    function ownerColor(name) {
      let h = 0;
      for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
      return __ctx.OWNER_COLORS[h % __ctx.OWNER_COLORS.length];
    }

    function membersPanel(project) {
      const members = project.members || [];
      if (!members.length) return '';
      const owner = project.capabilities?.manage;
      const chips = members.map((m) => {
        const role = m.role === 'owner' ? __ctx.tr('Owner') : m.role === 'editor' ? __ctx.tr('Editor') : __ctx.tr('Viewer');
        return `<span class="project-member-chip" data-role="${m.role}" title="${m.displayName || m.username} (${role})">${__ctx.iconSvg('user-round', 'project-member-icon')}<span>${m.displayName || m.username}</span></span>`;
      }).join('');
      return `<div class="project-members-panel" data-el="membersPanel" title="${owner ? __ctx.tr('Mitglieder verwalten') : __ctx.tr('Projektmitglieder')}"${owner ? ' role="button" tabindex="0"' : ''}>
        <span class="project-members-icon">${__ctx.iconSvg('users')}</span><span class="project-members-sep"></span><span class="project-member-chips">${chips}</span>
      </div>`;
    }

  return { initials, ownerColor, membersPanel };
}
