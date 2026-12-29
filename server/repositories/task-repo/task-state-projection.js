'use strict';

/**
 * Project task, diary, tag, comment, and page data into the caller's state view.
 */

const { uid } = require('../../domain');

function installTaskStateProjection(__ctx) {
  
    async function getState(userId) {
      const ownedOrShared = `SELECT id FROM tasks t WHERE ${__ctx.access.taskVisibilityPredicate('t')}`;
      const [tasksR, subsR, commentsR, workR, taskTagsR, daysR, extrasR, tagsR, projectsList] = await Promise.all([
        __ctx.db.query(`SELECT t.*, COALESCE(ou.display_name, ou.username, '') AS owner_name
          FROM tasks t LEFT JOIN users ou ON ou.id = COALESCE(t.owner_id, t.user_id)
          WHERE t.id IN (${ownedOrShared}) ORDER BY t.created_at DESC, t.id DESC`, [userId]),
        __ctx.db.query(`SELECT * FROM subtasks WHERE task_id IN (${ownedOrShared}) ORDER BY position ASC, id ASC`, [userId]),
        __ctx.db.query(`SELECT * FROM comments WHERE task_id IN (${ownedOrShared}) ORDER BY created_at ASC, id ASC`, [userId]),
        __ctx.db.query('SELECT task_id, work_date, hours, task_title FROM work_logs WHERE user_id = $1 ORDER BY work_date ASC', [userId]),
        __ctx.db.query(`SELECT task_id, name FROM task_labels WHERE task_id IN (${ownedOrShared}) ORDER BY name ASC`, [userId]),
        __ctx.db.query('SELECT work_date, notes FROM days WHERE user_id = $1', [userId]),
        __ctx.db.query('SELECT id, work_date, title, hours, project_id FROM day_extras WHERE user_id = $1 ORDER BY created_at ASC, id ASC', [userId]),
        __ctx.db.query('SELECT name FROM tags WHERE user_id = $1 ORDER BY name ASC', [userId]),
        __ctx.projects.listProjects(userId),
      ]);
      const projectCommentsR = await __ctx.db.query(
        `SELECT pc.id, pc.project_id, pc.user_id, pc.text, pc.created_at
         FROM project_comments pc
         WHERE ${__ctx.access.projectMembershipPredicate('pc', 'project_id')}
         ORDER BY pc.created_at ASC, pc.id ASC`,
        [userId]
      );
  
      const projectRoleById = new Map(projectsList.map((p) => [p.id, p.role]));
      const taskMap = new Map();
      const tasks = [];
      for (const row of tasksR.rows) {
        const t = {
          id: row.id,
          title: row.title || '',
          list: row.list || 'inbox',
          done: !!row.done,
          createdAt: row.created_at,
          completedAt: row.completed_at || null,
          waitingFor: row.waiting_for || '',
          due: row.due || '',
          note: row.note || '',
          priority: Number(row.priority) || 5,
          prevList: row.prev_list || undefined,
          projectId: projectRoleById.has(row.project_id) ? row.project_id : null,
          ownerId: row.owner_id || row.user_id || null,
          ownerName: row.owner_name || '',
          createdBy: row.user_id || null,
          tags: [],
          workDays: [],
        };
        t.owned = t.ownerId === userId;
        const accessRole = t.owned ? 'owner' : (projectRoleById.get(t.projectId) || null);
        t.capabilities = __ctx.access.taskCapabilities(accessRole, t.owned);
        taskMap.set(t.id, t);
        tasks.push(t);
      }
  
      for (const s of subsR.rows) {
        const t = taskMap.get(s.task_id);
        if (!t) continue;
        if (!t.subtasks) t.subtasks = [];
        t.subtasks.push({
          id: s.id,
          title: s.title || '',
          done: !!s.done,
          note: s.note || '',
        });
      }

      if (typeof __ctx.links?.resolveLinkTargetFor === 'function') {
        for (const task of tasks) {
          const projected = await __ctx.projectNote(
            __ctx.db, userId, `task:${task.id}:note`, task.note
          );
          task.note = projected.note;
          if (projected.preservationToken) task.notePreservationToken = projected.preservationToken;
          for (const subtask of task.subtasks || []) {
            const subProjected = await __ctx.projectNote(
              __ctx.db, userId, `subtask:${subtask.id}:note`, subtask.note
            );
            subtask.note = subProjected.note;
            if (subProjected.preservationToken) subtask.notePreservationToken = subProjected.preservationToken;
          }
        }
      }
  
      for (const c of commentsR.rows) {
        const t = taskMap.get(c.task_id);
        if (!t || !t.capabilities.readComments) continue;
        if (!t.comments) t.comments = [];
        t.comments.push({
          id: c.id,
          text: c.text,
          createdAt: c.created_at,
          canEdit: c.user_id === userId && t.capabilities.edit,
        });
      }
  
      for (const w of workR.rows) {
        const t = taskMap.get(w.task_id);
        if (!t) continue;
        if (!t.workDays.includes(w.work_date)) t.workDays.push(w.work_date);
        const hrs = Number(w.hours || 0);
        if (hrs > 0) {
          if (!t.workHours) t.workHours = {};
          t.workHours[w.work_date] = hrs;
        }
      }
  
      for (const tt of taskTagsR.rows) {
        const t = taskMap.get(tt.task_id);
        if (!t) continue;
        t.tags.push(tt.name);
      }
  
      const days = {};
      for (const d of daysR.rows) {
        days[d.work_date] = { notes: d.notes || '' };
      }
      for (const ex of extrasR.rows) {
        if (!days[ex.work_date]) days[ex.work_date] = { notes: '' };
        if (!days[ex.work_date].extras) days[ex.work_date].extras = [];
        days[ex.work_date].extras.push({
          id: ex.id,
          title: ex.title || '',
          hours: Number(ex.hours || 0),
          projectId: projectRoleById.has(ex.project_id) ? ex.project_id : null,
        });
      }
  
      // Work logs stay with the worker. If the task is no longer accessible,
      // keep the date/hours as a read-only historical diary entry.
      for (const w of workR.rows) {
        if (taskMap.has(w.task_id)) continue;
        const date = w.work_date;
        if (!days[date]) days[date] = { notes: '' };
        if (!days[date].extras) days[date].extras = [];
        days[date].extras.push({
          id: uid('hist'),
          title: String(w.task_title || 'Aufgabe'),
          hours: Number(w.hours || 0),
          historical: true,
        });
      }
  
      const tagNames = tagsR.rows.map((r) => r.name);
      const projectMap = new Map(projectsList.map((p) => [p.id, p]));
      const editableProjects = new Set();
      for (const project of projectsList) {
        if (!projectCommentsR.rows.some((comment) => comment.project_id === project.id && comment.user_id === userId)) continue;
        const allowed = await __ctx.access.authorize(__ctx.db, {
          userId, action: 'project.comment.update', resource: { type: 'project', id: project.id },
        });
        if (allowed) editableProjects.add(project.id);
      }
      for (const c of projectCommentsR.rows) {
        const p = projectMap.get(c.project_id);
        if (!p || !p.capabilities.readComments) continue;
        if (!p.comments) p.comments = [];
        p.comments.push({
          id: c.id,
          text: c.text,
          createdAt: c.created_at,
          canEdit: c.user_id === userId && editableProjects.has(c.project_id),
        });
      }
  
      // Optional description pages. Empty arrays keep old projects unchanged and
      // make the "no pages" opt-out explicit for the client.
      const pagesByProject = new Map();
      const readablePageProjects = projectsList.filter((project) => project.capabilities.readPages);
      if (__ctx.pages && readablePageProjects.length) {
        const rows = await __ctx.pages.listPagesForOwnerIds(
          __ctx.db, userId, readablePageProjects.map((p) => p.id)
        );
        for (const row of rows) {
          if (!pagesByProject.has(row.ownerId)) pagesByProject.set(row.ownerId, []);
          pagesByProject.get(row.ownerId).push({
            id: row.id,
            title: row.title,
            content: row.content,
            contentFormat: row.contentFormat,
            preservationToken: row.preservationToken,
            revision: row.revision,
            position: row.position,
            updatedAt: row.updatedAt,
            updatedBy: row.updatedBy,
          });
        }
      }
      for (const p of projectsList) p.pages = pagesByProject.get(p.id) || [];
  
      return { tasks, days, tags: tagNames, projects: projectsList };
    }

  return { getState };
}

module.exports = { installTaskStateProjection };
