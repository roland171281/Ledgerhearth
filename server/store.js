'use strict';

const { createUserRepo } = require('./repositories/user-repo');
const { createTaskRepo } = require('./repositories/task-repo');
const { createSubtaskRepo } = require('./repositories/subtask-repo');
const { createCommentRepo } = require('./repositories/comment-repo');
const { createDiaryRepo } = require('./repositories/diary-repo');
const { createTagRepo } = require('./repositories/tag-repo');
const { createProjectRepo } = require('./repositories/project-repo');
const { createProjectJournalRepo } = require('./repositories/project-journal-repo');
const { createPagesRepo } = require('./repositories/pages-repo');
const { createProjectAccess } = require('./services/project-access');
const { createLinkService } = require('./services/link-service');
const { createHistoryRepo } = require('./repositories/history-repo');
const { createAttachmentRepo } = require('./repositories/attachment-repo');
const { createAuditRepo } = require('./repositories/audit-repo');
const { createSearchRepo } = require('./repositories/search-repo');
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
  const projectAccess = createProjectAccess(db);
  const tags = createTagRepo(db);
  const history = createHistoryRepo(db, { access: projectAccess });
  const users = createUserRepo(db);
  const projectJournal = createProjectJournalRepo(db, { policy: projectAccess });
  const links = createLinkService(db, { access: projectAccess });
  const projects = createProjectRepo(db, { journal: projectJournal, access: projectAccess, links });
  // Optional project description pages: owners/editors write, members read, untouched
  // projects keep using projects.description.
  const projectPages = createPagesRepo(db, {
    table: 'project_pages',
    ownerColumn: 'project_id',
    access: projectAccess,
    notFoundMessage: 'Projekt nicht gefunden',
    links,
    resolveAccess: async (q, userId, projectId) => {
      const read = await projectAccess.authorize(q, {
        userId, action: 'project.pages.read', resource: { type: 'project', id: projectId },
      });
      if (!read) return null;
      const write = await projectAccess.authorize(q, {
        userId, action: 'project.pages.write', resource: { type: 'project', id: projectId },
      });
      return { read, write };
    },
    lockWrite: (tx, _userId, projectId) => projectAccess.lockProjectTx(tx, projectId),
    onChange: async (tx, { userId, ownerId, actor, before, after }) => {
      await projectJournal.recordProjectHistoryTx(tx, {
        userId, projectId: ownerId, actor, action: 'update',
        oldSnap: { pages: before }, newSnap: { pages: after },
      });
    },
  });
  const tasks = createTaskRepo(db, { history, tags, projects, access: projectAccess, pages: projectPages, links });
  const { lockTaskAccessTx, ...taskMethods } = tasks;
  const subtasks = createSubtaskRepo(db, { history, policy: projectAccess, lockTaskAccessTx });
  const comments = createCommentRepo(db, { policy: projectAccess, lockTaskAccessTx });
  const diary = createDiaryRepo(db, { history, policy: projectAccess, lockTaskAccessTx });
  const attachments = createAttachmentRepo(db, { policy: projectAccess, lockTaskAccessTx });
  const audit = createAuditRepo(db);
  const search = createSearchRepo(db, { access: projectAccess });

  return composeStoreParts([
    users,
    taskMethods,
    subtasks,
    comments,
    diary,
    {
      createTag: tags.createTag,
      renameOrMergeTag: tags.renameOrMergeTag,
      deleteTag: tags.deleteTag,
    },
    projects,
    {
      getProjectPage: projectPages.getPage,
      listProjectPages: projectPages.listPages,
      createProjectPage: projectPages.createPage,
      updateProjectPage: projectPages.updatePage,
      deleteProjectPage: projectPages.deletePage,
      reorderProjectPages: projectPages.reorderPages,
    },
    projectJournal,
    projectAccess,
    {
      listLinkTargets: links.listTargets,
      resolveLinkTarget: links.resolveLinkTarget,
      listForwardLinks: links.listForward,
      listBacklinks: links.listBacklinks,
      backfillLinks: links.backfillLinks,
    },
    attachments,
    audit,
    search,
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
