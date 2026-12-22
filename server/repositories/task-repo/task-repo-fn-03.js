'use strict';

/**
 * Factory module createTaskRepo: functions (task-repo-fn-03).
 */

function installTaskRepoFn03(__ctx) {
  
  
    async function restoreTaskRevision(userId, taskId, rev, actor = 'system') {
      const restoredId = await __ctx.db.transaction(async (tx) => {
        let histR;
        if (rev !== undefined && rev !== null) {
          histR = await tx.query(
            'SELECT rev, snapshot FROM task_history WHERE task_id = $1 AND rev = $2',
            [taskId, Number(rev)]
          );
        } else {
          histR = await tx.query(
            'SELECT rev, snapshot FROM task_history WHERE task_id = $1 ORDER BY rev DESC LIMIT 1',
            [taskId]
          );
        }
        if (!histR.rows[0]) return null;
  
        const snap = __ctx.parseJsonCol(histR.rows[0].snapshot);
        const oldSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, taskId);
  
        const list = __ctx.LISTS.has(snap.list) ? snap.list : 'inbox';
        const done = !!snap.done || list === 'done';
        // Legacy snapshots have no projectId -> null. Existing/inactive/foreign
        // projects are dropped instead of failing the restore.
        const projectId = await __ctx.assignableProjectId(tx, userId, snap.projectId);
  
        if (oldSnap) {
          await tx.query(
            `UPDATE tasks
             SET title = $1, list = $2, done = $3, completed_at = $4, waiting_for = $5,
                 due = $6, note = $7, priority = $8, prev_list = $9, project_id = $10, updated_at = NOW()
             WHERE id = $11`,
            [
              String(snap.title || ''),
              list,
              done,
              done ? (snap.completedAt || new Date().toISOString()) : null,
              String(snap.waitingFor || ''),
              String(snap.due || ''),
              String(snap.note || ''),
              __ctx.clampPriority(snap.priority),
              snap.prevList || null,
              projectId,
              taskId,
            ]
          );
          await tx.query('DELETE FROM subtasks WHERE task_id = $1', [taskId]);
          await tx.query('DELETE FROM task_tags WHERE task_id = $1', [taskId]);
          await tx.query('DELETE FROM work_logs WHERE task_id = $1 AND user_id = $2', [taskId, userId]);
        } else {
          await tx.query(
            `INSERT INTO tasks (id, user_id, owner_id, title, list, done, created_at, completed_at, waiting_for, due, note, priority, prev_list, project_id)
             VALUES ($1, $2, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [
              taskId,
              userId,
              String(snap.title || ''),
              list,
              done,
              snap.createdAt || new Date().toISOString(),
              done ? (snap.completedAt || new Date().toISOString()) : null,
              String(snap.waitingFor || ''),
              String(snap.due || ''),
              String(snap.note || ''),
              __ctx.clampPriority(snap.priority),
              snap.prevList || null,
              projectId,
            ]
          );
        }
  
        for (const raw of __ctx.normTags(snap.tags)) {
          const canon = await __ctx.tags.ensureTag(tx, userId, raw);
          if (canon) {
            await tx.query(
              'INSERT INTO task_tags (user_id, task_id, tag_name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
              [userId, taskId, canon]
            );
          }
        }
  
        const subs = Array.isArray(snap.subtasks) ? snap.subtasks : [];
        for (let i = 0; i < subs.length; i++) {
          const s = subs[i];
          await tx.query(
            `INSERT INTO subtasks (id, task_id, user_id, title, done, note, position)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [s.id ? String(s.id) : __ctx.uid('s'), taskId, userId, String(s.title || ''), !!s.done, String(s.note || ''), i]
          );
        }
  
        const hrsMap = snap.workHours || {};
        for (const d of snap.workDays || []) {
          if (!__ctx.DATE_RE.test(String(d))) continue;
          await tx.query(
            'INSERT INTO work_logs (user_id, task_id, work_date, hours, task_title) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING',
            [userId, taskId, d, __ctx.clampHours(hrsMap[d] || 0), String(snap.title || '')]
          );
        }
  
        // Restore both outgoing links of the task and incoming links from
        // unchanged sources that referenced it while it was deleted.
        await __ctx.links?.repairObjectLinks(tx, 'task', taskId);

        const newSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, taskId);
        await __ctx.history.recordHistoryTx(tx, { userId, taskId, actor, action: 'restore', oldSnap, newSnap });
        return taskId;
      });
  
      return restoredId ? __ctx.getTaskById(userId, restoredId) : null;
    }

  return { restoreTaskRevision };
}

module.exports = { installTaskRepoFn03 };
