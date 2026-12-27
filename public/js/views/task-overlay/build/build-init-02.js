'use strict';

/**
 * buildOverlay nested init statements (build-init-02).
 */

/** Runs extracted nested initialization statements. */
export function runBuildInit02(__ctx, __lc) {
  
      __lc.dueLabelOptions = {
        dateShort: __ctx.fmtDateShort,
        dateLong: __ctx.fmtDate,
        weekdayShort: (iso) => __ctx.i18n.formatWeekdayShort(__ctx.parseDueDate(iso)),
        overdueLabel: __ctx.tr('Überfällig'),
        todayLabel: __ctx.tr('Heute'),
        tomorrowLabel: __ctx.tr('Morgen'),
        dueLabel: __ctx.tr('Fällig'),
      };
  
  
      __lc.updateDueState = () => {
        const info = __lc.t.due ? __ctx.dueDateInfo(__lc.t.due, __ctx.todayStr(), __lc.dueLabelOptions) : null;
        const label = info ? info.label : __ctx.tr('Kein Datum');
        __lc.dueTrigger.className = 'due-trigger' + (info ? ` due-${info.state}` : ' due-none');
        __lc.dueTriggerLabel.textContent = label;
        __lc.dueTrigger.title = info ? info.title : __ctx.tr('Kein Datum');
        __lc.dueTrigger.setAttribute('aria-label', `${__ctx.tr('Fällig')}: ${label}`);
        __lc.dueClear.hidden = !info;
      };
  
  
      __lc.openDuePopover = () => {
        if (!__lc.duePopover.hidden) return;
        __lc.duePopover.hidden = false;
        __lc.dueTrigger.setAttribute('aria-expanded', 'true');
        __lc.due.focus();
      };
  
  
      __lc.closeDuePopover = (focusTrigger = false) => {
        if (__lc.duePopover.hidden) return;
        __lc.duePopover.hidden = true;
        __lc.dueTrigger.setAttribute('aria-expanded', 'false');
        if (focusTrigger) __lc.dueTrigger.focus();
      };
  
  
      __lc.dueTrigger.onclick = (e) => {
        e.stopPropagation();
        if (__lc.duePopover.hidden) __lc.openDuePopover();
        else __lc.closeDuePopover(true);
      };
  
  
      __lc.duePopover.addEventListener('click', (e) => e.stopPropagation());
  
  
      __lc.fieldsEl.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !__lc.duePopover.hidden) {
          e.preventDefault();
          e.stopPropagation();
          __lc.closeDuePopover(true);
        }
      });
  
  
      __lc.root.addEventListener('click', (e) => {
        if (!e.target.closest('.due-field')) __lc.closeDuePopover();
      });
  
  
      __lc.setDue = (value) => {
        __lc.t.due = value || '';
        __lc.due.value = __lc.t.due;
        __lc.updateDueState();
        __ctx.patchTaskRemote(__lc.t.id, { due: __lc.t.due });
      };
  
  
      __lc.due.value = __lc.t.due || '';
  
  
      __lc.updateDueState();
  
  
      __lc.due.onchange = () => __lc.setDue(__lc.due.value);
  
  
      for (const btn of __lc.fieldsEl.querySelectorAll('#f-due-quick button')) {
        btn.onclick = () => {
          if (btn.dataset.dueClear) { __lc.setDue(''); __lc.due.focus(); return; }
          const d = new Date();
          d.setDate(d.getDate() + Number(btn.dataset.dueDays));
          __lc.setDue(__ctx.localDateStr(d));
        };
      }
  
  
    
      __lc.prioOptions = [1, 2, 3, 4, 5].map((n) => ({
        value: String(n),
        label: `${n}${n === 1 ? ' ' + __ctx.tr('(kritisch)') : n === 5 ? ' ' + __ctx.tr('(niedrig)') : ''}`,
      }));
  
  
      __lc.setPriority = (value) => {
        __lc.t.priority = Number(value);
        __ctx.patchTaskRemote(__lc.t.id, { priority: __lc.t.priority });
        __ctx.render();
      };
  
  
      __lc.prioSelect = __ctx.createFieldSelect({
        root: __lc.root,
        field: __lc.fieldsEl.querySelector('#f-prio-field'),
        trigger: __lc.fieldsEl.querySelector('#f-prio-trigger'),
        menu: __lc.fieldsEl.querySelector('#f-prio-menu'),
        valueEl: __lc.fieldsEl.querySelector('#f-prio-value'),
        options: __lc.prioOptions,
        label: __ctx.tr('Priorität'),
        getValue: () => String(__lc.t.priority || 5),
        onSelect: __lc.setPriority,
      });
  
  
    
      // Project: exactly one (or none). Only active projects can be newly
      // assigned; the current finished project stays selectable while only an
      // owner sees the no-project option used to detach the task.
      __lc.projectOptions = () => {
        const opts = __lc.t.capabilities?.detach ? [{ value: '', label: __ctx.tr('Kein Projekt') }] : [];
        for (const p of __ctx.getData().projects || []) {
          if (p.id === __lc.t.projectId) {
            const label = p.status === 'active' ? p.name : `${p.name} (${p.status === 'completed' ? __ctx.tr('abgeschlossen') : __ctx.tr('archiviert')})`;
            opts.push({ value: p.id, label });
          } else if (p.status === 'active' && __lc.t.capabilities?.move && p.capabilities?.editTasks) {
            opts.push({ value: p.id, label: p.name });
          }
        }
        return opts;
      };
  
  
      __lc.setProject = (value) => {
        const nextProjectId = value || null;
        if (nextProjectId === (__lc.t.projectId || null)) return;
        if (nextProjectId ? !__lc.t.capabilities?.move : !__lc.t.capabilities?.detach) return;
        __lc.t.projectId = value || null;
        __ctx.patchTaskRemote(__lc.t.id, { projectId: __lc.t.projectId });
        __ctx.render();
      };
  
  
      __lc.projectSelect = __ctx.createFieldSelect({
        root: __lc.root,
        field: __lc.fieldsEl.querySelector('#f-project-field'),
        trigger: __lc.fieldsEl.querySelector('#f-project-trigger'),
        menu: __lc.fieldsEl.querySelector('#f-project-menu'),
        valueEl: __lc.fieldsEl.querySelector('#f-project-value'),
        options: __lc.projectOptions,
        label: __ctx.tr('Projekt'),
        getValue: () => __lc.t.projectId || '',
        onSelect: __lc.setProject,
      });
  
  
    
      __lc.ownerField = __lc.fieldsEl.querySelector('#f-owner-field');
  
  
      __lc.projectMembers = () => {
        const p = (__ctx.getData().projects || []).find((x) => x.id === __lc.t.projectId);
        return p?.members || [];
      };
  
  
      __lc.ownerOptions = () => __lc.projectMembers().map((m) => ({
        value: m.id,
        label: m.displayName || m.username || m.id,
      }));
  
  
      __lc.setOwner = (value) => {
        if (!value) return;
        __lc.t.ownerId = value;
        // The selected task is no longer owned by the current user; refresh the
        // authoritative state so `owned`/access lists do not keep a stale entry.
        __lc.t.owned = false;
        const member = __lc.ownerOptions().find((m) => m.value === value);
        if (member) __lc.t.ownerName = member.label;
        Promise.resolve(__ctx.patchTaskRemote(__lc.t.id, { ownerId: value }))
          .then(() => __ctx.loadAllData())
          .then(() => __ctx.render())
          .catch((e) => console.error('[transferTask]', e));
        __ctx.render();
      };
  
  
      __lc.ownerSelect = __ctx.createFieldSelect({
        root: __lc.root,
        field: __lc.ownerField,
        trigger: __lc.fieldsEl.querySelector('#f-owner-trigger'),
        menu: __lc.fieldsEl.querySelector('#f-owner-menu'),
        valueEl: __lc.fieldsEl.querySelector('#f-owner-value'),
        options: __lc.ownerOptions,
        label: __ctx.tr('Eigentümer'),
        getValue: () => __lc.t.ownerId || '',
        onSelect: __lc.setOwner,
      });
  
  
    
      // Mouse wheel on list / priority / due: change the value directly on the field (like hours in the diary)
      __lc.wheelStep = (el, fn) => el.addEventListener('wheel', (e) => {
        e.preventDefault();
        fn(e.deltaY < 0 ? 1 : -1);
      }, { passive: false });
  
  
      __lc.listTrigger = __lc.fieldsEl.querySelector('#f-list-trigger');
  
  
      __lc.wheelStep(__lc.listTrigger, (dir) => {
        if (__lc.listTrigger.disabled) return;
        const opts = __lc.listOptions();
        const i = opts.findIndex((o) => o.value === __lc.t.list);
        const ni = Math.max(0, Math.min(opts.length - 1, i + dir));
        if (ni !== i) __lc.setList(opts[ni].value);
      });
  
  
      __lc.prioTrigger = __lc.fieldsEl.querySelector('#f-prio-trigger');
  
  
      __lc.wheelStep(__lc.prioTrigger, (dir) => {
        const v = Math.max(1, Math.min(5, Number(__lc.t.priority || 5) + dir));
        if (String(v) !== String(__lc.t.priority || 5)) __lc.setPriority(String(v));
      });
  
}
