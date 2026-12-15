'use strict';

const { createUserRepo } = require('./repositories/user-repo');
const { createTaskRepo } = require('./repositories/task-repo');
const { createSubtaskRepo } = require('./repositories/subtask-repo');
const { createCommentRepo } = require('./repositories/comment-repo');
const { createDiaryRepo } = require('./repositories/diary-repo');
const { createTagRepo } = require('./repositories/tag-repo');
const { createProjectRepo } = require('./repositories/project-repo');
const { createProjectJournalRepo } = require('./repositories/project-journal-repo');
const { createHistoryRepo } = require('./repositories/history-repo');
const { createAttachmentRepo } = require('./repositories/attachment-repo');
const { createAuditRepo } = require('./repositories/audit-repo');
const { LISTS, normTags, clampHours, clampPriority } = require('./domain');
const {
  diffSnapshots,
  isCoalescableChangeSet,
  stableSubtasks,
  parseJsonCol,
} = require('./services/history-service');

/** Merges repository method maps and rejects silent name collisions. */
function composeStoreParts(parts) {
  const store = {};
  for (const part of parts) {
    for (const [name, value] of Object.entries(part)) {
      if (Object.prototype.hasOwnProperty.call(store, name)) {
        throw new Error(`Duplicate store method: ${name}`);
      }
      store[name] = value;
    }
  }
  return store;
}

/**
 * Store facade: composes repositories into the stable API used by HTTP routes,
 * MCP, scripts and tests. Repositories own SQL; services own pure domain logic.
 */
function createStore(db) {
  const tags = createTagRepo(db);
  const history = createHistoryRepo(db);
  const users = createUserRepo(db);
  const projectJournal = createProjectJournalRepo(db);
  const projects = createProjectRepo(db, { journal: projectJournal });
  const tasks = createTaskRepo(db, { history, tags, projects });
  const subtasks = createSubtaskRepo(db, { history });
  const comments = createCommentRepo(db);
  const diary = createDiaryRepo(db, { history });
  const attachments = createAttachmentRepo(db);
  const audit = createAuditRepo(db);

  return composeStoreParts([
    users,
    tasks,
    subtasks,
    comments,
    diary,
    {
      createTag: tags.createTag,
      renameOrMergeTag: tags.renameOrMergeTag,
      deleteTag: tags.deleteTag,
    },
    projects,
    projectJournal,
    attachments,
    audit,
    {
      getTaskHistory: history.getTaskHistory,
      listDeletedTasks: history.listDeletedTasks,
    },
  ]);
}

module.exports = {
  createStore,
  composeStoreParts,
  LISTS,
  // Pure helpers exported for unit tests (no production behavior impact).
  normTags,
  clampHours,
  clampPriority,
  diffSnapshots,
  isCoalescableChangeSet,
  stableSubtasks,
  parseJsonCol,
};
