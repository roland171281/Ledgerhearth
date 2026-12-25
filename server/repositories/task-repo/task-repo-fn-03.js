'use strict';

/**
 * Factory module createTaskRepo: functions (task-repo-fn-03).
 */

function installTaskRepoFn03(__ctx) {
  async function lockTaskLifecycleTx(tx, taskId) {
    await tx.query(
      'INSERT INTO task_lifecycle_locks (task_id) VALUES ($1) ON CONFLICT DO NOTHING',
      [taskId]
    );
    await tx.query('SELECT task_id FROM task_lifecycle_locks WHERE task_id = $1 FOR UPDATE', [taskId]);
  }

  async function lockTaskAccessTx(tx, taskId, additionalProjectId = null) {
    await lockTaskLifecycleTx(tx, taskId);
    await __ctx.access.lockTaskProjectTx?.(tx, taskId, additionalProjectId);
  }

  async function purgeTask(userId, taskId) {
    return __ctx.db.transaction(async (tx) => {
      await lockTaskLifecycleTx(tx, taskId);
      const currentDelete = await tx.query(
        `SELECT h.id FROM task_history h
         WHERE h.task_id = $1 AND h.user_id = $2 AND h.action = 'delete'
           AND NOT EXISTS (SELECT 1 FROM tasks WHERE id = $1)
           AND NOT EXISTS (
             SELECT 1 FROM task_history h2
             WHERE h2.task_id = $1 AND h2.history_seq > h.history_seq
           )
         ORDER BY h.history_seq DESC LIMIT 1 FOR UPDATE`,
        [taskId, userId]
      );
      if (!currentDelete.rows[0]) return false;
      await tx.query('DELETE FROM work_logs WHERE task_id = $1', [taskId]);
      await tx.query('DELETE FROM attachments WHERE task_id = $1', [taskId]);
      await tx.query('DELETE FROM task_history WHERE task_id = $1', [taskId]);
      await tx.query('DELETE FROM task_lifecycle_locks WHERE task_id = $1', [taskId]);
      return true;
    });
  }
  
  
    async function restoreTaskRevision(userId, taskId, selector, actor = 'system') {
      const restoredId = await __ctx.db.transaction(async (tx) => {
        await lockTaskLifecycleTx(tx, taskId);
        const ownerR = await tx.query('SELECT owner_id FROM tasks WHERE id = $1 FOR UPDATE', [taskId]);
        if (ownerR.rows[0] && ownerR.rows[0].owner_id !== userId) return null;
        const oldSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, taskId);
        let histR;
        if (typeof selector === 'string' || (selector && typeof selector.historyId === 'string')) {
          const historyId = typeof selector === 'string' ? selector : selector.historyId;
          histR = oldSnap
            ? await tx.query(
              "SELECT rev, snapshot, action, user_id, changes FROM task_history WHERE task_id = $1 AND id = $2 AND action <> 'delete'",
              [taskId, historyId]
            )
            : await tx.query(
              `SELECT h.rev, h.snapshot, h.action, h.user_id, h.changes FROM task_history h
               WHERE h.task_id = $1 AND h.id = $3 AND h.action = 'delete'
                 AND (h.user_id = $2 OR h.snapshot->>'ownerId' = $2)
                 AND h.trash_restore_eligible = TRUE
                 AND h.rev = (SELECT MAX(h2.rev) FROM task_history h2 WHERE h2.task_id = $1 AND h2.user_id = h.user_id)
                 AND NOT EXISTS (SELECT 1 FROM tasks WHERE id = $1)
                 AND NOT EXISTS (
                   SELECT 1 FROM task_history h2
                   WHERE h2.task_id = $1 AND h2.history_seq > h.history_seq
                 )`,
              [taskId, userId, historyId]
            );
        } else if (Number.isInteger(selector) || (selector && Number.isInteger(selector.rev))) {
          const rev = Number.isInteger(selector) ? selector : selector.rev;
          histR = oldSnap
            ? await tx.query(
              "SELECT rev, snapshot, action, user_id, changes FROM task_history WHERE task_id = $1 AND user_id = $2 AND rev = $3 AND action <> 'delete'",
              [taskId, userId, rev]
            )
            : await tx.query(
              `SELECT h.rev, h.snapshot, h.action, h.user_id, h.changes FROM task_history h
               WHERE h.task_id = $1 AND h.user_id = $2 AND h.rev = $3 AND h.action = 'delete'
                 AND h.trash_restore_eligible = TRUE
                 AND h.rev = (SELECT MAX(h2.rev) FROM task_history h2 WHERE h2.task_id = $1 AND h2.user_id = $2)
                 AND NOT EXISTS (SELECT 1 FROM tasks WHERE id = $1)
                 AND NOT EXISTS (
                   SELECT 1 FROM task_history h2
                   WHERE h2.task_id = $1 AND h2.history_seq > h.history_seq
                 )`,
              [taskId, userId, rev]
            );
        } else {
          return null;
        }
        if (!histR.rows[0]) return null;
        const selected = histR.rows[0];
        const changes = __ctx.parseJsonCol(selected.changes);
        if (selected.user_id !== userId && Object.keys(changes).length === 1 && changes.work) return null;
  
        const snap = __ctx.parseJsonCol(selected.snapshot);
  
        const list = __ctx.LISTS.has(snap.list) ? snap.list : 'inbox';
        const done = !!snap.done || list === 'done';
        const creatorId = snap.creatorId || userId;
        const ownerId = snap.ownerId || creatorId;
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
        } else {
          await tx.query(
            `INSERT INTO tasks (id, user_id, owner_id, title, list, done, created_at, completed_at, waiting_for, due, note, priority, prev_list, project_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
            [
              taskId,
              creatorId,
              ownerId,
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
  
        // Restore both outgoing links of the task and incoming links from
        // unchanged sources that referenced it while it was deleted.
        await __ctx.links?.repairObjectLinks(tx, 'task', taskId);

        const newSnap = await __ctx.history.buildTaskSnapshotTx(tx, userId, taskId);
        await __ctx.history.recordHistoryTx(tx, { userId, taskId, actor, action: 'restore', oldSnap, newSnap });
        return taskId;
      });
  
      return restoredId ? __ctx.getTaskById(userId, restoredId) : null;
    }

  return { restoreTaskRevision, purgeTask, lockTaskLifecycleTx, lockTaskAccessTx };
}

module.exports = { installTaskRepoFn03 };
