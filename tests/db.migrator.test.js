'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');
const { runMigrations } = require('../server/db/migrator');

test('DB-Migrator: applies migrations once, keeps priorities stable and honors legacy markers', async () => {
  // Restart safety is critical: 002_priority_invert is NOT idempotent, so the
  // migrator must record it and never run it twice on the same database.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-migrator-'));
  try {
    const db1 = createDatabase({ databaseUrl: '', pgliteDir: dir });
    await db1.initSchema();
    const migrations1 = await db1.query('SELECT id FROM schema_migrations ORDER BY id');
    assert.deepEqual(migrations1.rows.map((r) => r.id), [
      '001_init',
      '002_priority_invert',
      '003_user_locale',
      '004_user_prefs',
      '005_theme_unset',
      '006_user_admin',
      '007_user_font_size',
      '008_app_meta',
      '009_projects',
      '010_project_description',
      '011_project_journal',
      '012_project_sharing',
      '013_worklog_history',
      '014_project_time',
      '015_project_pages',
      '016_project_attachments',
      '017_project_document_format',
      '018_typed_links',
      '019_search_documents',
      '020_task_history_order',
      '021_task_attachment_lifecycle',
      '022_attachment_url_rotation',
      '023_task_scoped_labels',
      '024_project_description_attachments',
      '025_attachment_image_dimensions',
    ]);
    const meta1 = await db1.query("SELECT value FROM app_meta WHERE key = 'schema_version'");
    assert.equal(meta1.rows[0].value, '025');

    const store1 = createStore(db1);
    const user = await store1.createUser({ username: 'alice', password: 'geheim' });
    assert.equal(user.font_size, 'normal');
    const task = await store1.createTask(user.id, { title: 'Kritisch', priority: 1 });
    await db1.close();

    // Restart: initSchema must not re-run 002 (priority would otherwise flip to 5).
    const db2 = createDatabase({ databaseUrl: '', pgliteDir: dir });
    await db2.initSchema();
    const task2 = await db2.query('SELECT priority FROM tasks WHERE id = $1', [task.id]);
    assert.equal(Number(task2.rows[0].priority), 1);
    const count2 = await db2.query('SELECT COUNT(*)::int AS n FROM schema_migrations');
    assert.equal(count2.rows[0].n, 25); // 001..025

    // Legacy marker from pre-migrator databases: 002 is recorded, but not re-applied.
    await db2.query("DELETE FROM schema_migrations WHERE id = '002_priority_invert'");
    await db2.query("INSERT INTO schema_migrations (id) VALUES ('priority-scale-invert')");
    await db2.close();

    const db3 = createDatabase({ databaseUrl: '', pgliteDir: dir });
    await db3.initSchema();
    const task3 = await db3.query('SELECT priority FROM tasks WHERE id = $1', [task.id]);
    assert.equal(Number(task3.rows[0].priority), 1);
    const marker = await db3.query("SELECT id FROM schema_migrations WHERE id = '002_priority_invert'");
    assert.equal(marker.rows.length, 1);
    await db3.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('022_attachment_url_rotation updates legacy project URLs and persisted references', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    const store = createStore(db);
    const user = await store.createUser({ username: 'attachment-owner', password: 'secret' });
    await db.query('INSERT INTO projects (id, user_id, name) VALUES ($1, $2, $3)', ['project-old', user.id, 'Old']);
    await db.query(
      "INSERT INTO project_members (project_id, user_id, role, created_at) VALUES ('project-old', $1, 'owner', NOW())", [user.id]
    );
    await db.query(
      `INSERT INTO attachments (id, user_id, project_id, scope_type, filename, mime, data, created_at)
       VALUES ('legacy-project-image', $1, 'project-old', 'project', 'old.png', 'image/png', $2, NOW())`,
      [user.id, Buffer.from('old-image')]
    );
    const oldUrl = '/api/attachments/legacy-project-image';
    await store.createTask(user.id, { id: 'rotation-task', title: 'Rotation', projectId: 'project-old', note: oldUrl });
    await db.query('UPDATE projects SET description = $1 WHERE id = $2', [oldUrl, 'project-old']);
    await db.query(
      `INSERT INTO project_pages (id, project_id, content, content_format, content_doc)
       VALUES ('rotation-page', 'project-old', $1, 'blocks', $2::jsonb)`,
      [oldUrl, JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { src: oldUrl } }] })]
    );
    await db.query(
      `INSERT INTO task_history (id, user_id, task_id, rev, changed_at, actor, action, changes, snapshot)
       VALUES ('rotation-history', $1, 'rotation-task', 2, NOW(), 'test', 'update', $2::jsonb, $3::jsonb)`,
      [user.id, JSON.stringify({ note: { old: oldUrl, new: oldUrl } }), JSON.stringify({ note: oldUrl })]
    );
    const migrate = require('../server/db/migrations/022_attachment_url_rotation');
    await db.transaction((tx) => migrate(tx));
    const rotated = await db.query('SELECT id, scope_type, url_rotated_at FROM attachments');
    assert.equal(rotated.rows.length, 1);
    const newUrl = `/api/attachments/${rotated.rows[0].id}`;
    assert.notEqual(newUrl, oldUrl);
    assert.equal(rotated.rows[0].scope_type, 'project');
    assert.ok(rotated.rows[0].url_rotated_at);
    const task = await db.query('SELECT note FROM tasks WHERE id = $1', ['rotation-task']);
    const project = await db.query('SELECT description FROM projects WHERE id = $1', ['project-old']);
    const page = await db.query('SELECT content, content_doc::text AS doc FROM project_pages WHERE id = $1', ['rotation-page']);
    const history = await db.query('SELECT snapshot::text AS snapshot, changes::text AS changes FROM task_history WHERE id = $1', ['rotation-history']);
    for (const value of [task.rows[0].note, project.rows[0].description, page.rows[0].content,
      page.rows[0].doc, history.rows[0].snapshot, history.rows[0].changes]) {
      assert.ok(value.includes(newUrl));
      assert.equal(value.includes(oldUrl), false);
    }
  } finally {
    await db.close();
  }
});

test('023_task_scoped_labels detaches migrated task labels from personal registries', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    await db.query("INSERT INTO users (id, username, created_at) VALUES ('label-owner', 'owner', NOW())");
    await db.query("INSERT INTO users (id, username, created_at) VALUES ('label-editor', 'editor', NOW())");
    await db.query("INSERT INTO tasks (id, user_id, title, created_at) VALUES ('label-task', 'label-owner', 'Shared', NOW())");
    await db.query("INSERT INTO tags (user_id, name) VALUES ('label-owner', 'Shared'), ('label-editor', 'shared'), ('label-editor', 'Editor only')");
    await db.query('DROP TABLE task_labels');
    await db.query(`CREATE TABLE task_tags (
      user_id TEXT NOT NULL, task_id TEXT NOT NULL, tag_name TEXT NOT NULL,
      PRIMARY KEY (user_id, task_id, tag_name)
    )`);
    await db.query("INSERT INTO task_tags VALUES ('label-owner', 'label-task', 'Shared'), ('label-editor', 'label-task', 'shared'), ('label-editor', 'label-task', 'Editor only')");

    const migrationSql = fs.readFileSync(path.join(__dirname, '../server/db/migrations/023_task_scoped_labels.sql'), 'utf8');
    await db.transaction((tx) => tx.exec(migrationSql));
    const labels = await db.query('SELECT name FROM task_labels WHERE task_id = $1 ORDER BY LOWER(name)', ['label-task']);
    assert.deepEqual(labels.rows.map((row) => row.name.toLowerCase()), ['editor only', 'shared']);
    await db.query("DELETE FROM tags WHERE user_id = 'label-editor' AND name = 'shared'");
    const afterRegistryDelete = await db.query('SELECT name FROM task_labels WHERE task_id = $1 ORDER BY LOWER(name)', ['label-task']);
    assert.deepEqual(afterRegistryDelete.rows.map((row) => row.name.toLowerCase()), ['editor only', 'shared']);
  } finally {
    await db.close();
  }
});

test('024_project_description_attachments classifies only unambiguous legacy project images', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    const store = createStore(db);
    const owner = await store.createUser({ username: 'image-owner', password: 'secret' });
    const project = await store.createProject(owner.id, { id: 'image-project', name: 'Image project' });
    const otherProject = await store.createProject(owner.id, { id: 'other-image-project', name: 'Other project' });
    for (const id of [
      'legacy-project-image', 'legacy-cross-scope-image', 'legacy-multi-project-image',
      'legacy-page-cross-project-image', 'legacy-history-cross-project-image',
      'legacy-orphan-history-image', 'legacy-history-only-orphan-image', 'legacy-entity-private-image1',
      'legacy-encoded-project-image', 'legacy-mixed-encoded-project-image', 'legacy-upper-project-image',
      'legacy-prefix-image', 'legacy-prefix-image-extra',
    ]) {
      await db.query(
        'INSERT INTO attachments (id, user_id, filename, mime, data, created_at) VALUES ($1, $2, $3, $4, $5, NOW())',
        [id, owner.id, `${id}.png`, 'image/png', Buffer.from('image')]
      );
    }
    const url = (id) => `/api/attachments/${id}`;
    await db.query(
      'UPDATE projects SET description = $1 WHERE id = $2',
      [`${url('legacy-project-image')} ${url('legacy-cross-scope-image')} ${url('legacy-multi-project-image')} ${url('legacy-page-cross-project-image')} ${url('legacy-history-cross-project-image')} ${url('legacy-orphan-history-image')} ${url('legacy-entity-private-image1')} &#47;api/attachments/legacy-encoded-project-image ${url('legacy-mixed-encoded-project-image')} &#47;api/attachments/legacy-mixed-encoded-project-image /API/attachments/legacy-upper-project-image ${url('legacy-prefix-image')} ${url('legacy-prefix-image-extra')}`, project.id]
    );
    await store.createTask(owner.id, {
      id: 'legacy-entity-private-task', title: 'Private encoded attachment reference',
      note: '<img src="&#47;api/attachments/legacy-entity-private-image&#49;">',
    });
    await db.query('UPDATE projects SET description = $1 WHERE id = $2', [url('legacy-multi-project-image'), otherProject.id]);
    await db.query(
      `INSERT INTO project_pages (id, project_id, content, content_format, content_doc)
       VALUES ('legacy-project-image-page', $1, $2, 'blocks', $3::jsonb)`,
      [project.id, url('legacy-project-image'), JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { src: url('legacy-project-image') } }] })]
    );
    await db.query(
      `INSERT INTO project_history (id, user_id, project_id, rev, changed_at, actor, action, changes)
       VALUES ('legacy-project-image-history', $1, $2, 99, NOW(), 'test', 'update', $3::jsonb)`,
      [owner.id, project.id, JSON.stringify({ description: { old: null, new: url('legacy-project-image') } })]
    );
    await db.query(
      `INSERT INTO project_pages (id, project_id, content, content_format, content_doc)
       VALUES ('legacy-page-cross-project', $1, $2, 'blocks', $3::jsonb)`,
      [otherProject.id, url('legacy-page-cross-project-image'), JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { src: url('legacy-page-cross-project-image') } }] })]
    );
    await db.query(
      `INSERT INTO project_history (id, user_id, project_id, rev, changed_at, actor, action, changes)
       VALUES ('legacy-history-cross-project', $1, $2, 99, NOW(), 'test', 'update', $3::jsonb)`,
      [owner.id, otherProject.id, JSON.stringify({ description: { old: null, new: url('legacy-history-cross-project-image') } })]
    );
    await db.query(
      `INSERT INTO project_history (id, user_id, project_id, rev, changed_at, actor, action, changes)
       VALUES ('legacy-orphan-history', $1, 'deleted-project', 99, NOW(), 'test', 'delete', $2::jsonb)`,
      [owner.id, JSON.stringify({ description: { old: url('legacy-orphan-history-image'), new: null } })]
    );
    await db.query(
      `INSERT INTO project_history (id, user_id, project_id, rev, changed_at, actor, action, changes)
       VALUES ('legacy-history-only-orphan', $1, 'another-deleted-project', 99, NOW(), 'test', 'delete', $2::jsonb)`,
      [owner.id, JSON.stringify({ description: { old: url('legacy-history-only-orphan-image'), new: null } })]
    );
    await db.query(
      'INSERT INTO days (user_id, work_date, notes) VALUES ($1, $2, $3)',
      [owner.id, '2026-12-29', url('legacy-cross-scope-image')]
    );

    const migrate = require('../server/db/migrations/024_project_description_attachments');
    await db.transaction((tx) => migrate(tx));
    const attachments = await db.query(
      'SELECT id, filename, scope_type, project_id, url_rotated_at FROM attachments ORDER BY filename'
    );
    const classified = attachments.rows.find((row) => row.filename === 'legacy-project-image.png');
    const classifiedPrefix = attachments.rows.find((row) => row.filename === 'legacy-prefix-image-extra.png');
    assert.ok(classified);
    assert.ok(classifiedPrefix);
    assert.equal(attachments.rows.find((row) => row.filename === 'legacy-prefix-image.png').scope_type, 'legacy');
    assert.notEqual(classified.id, 'legacy-project-image');
    assert.equal(classified.project_id, project.id);
    assert.ok(classified.url_rotated_at);
    assert.deepEqual(attachments.rows.filter((row) => row.scope_type === 'legacy').map((row) => row.id).sort(), [
      'legacy-cross-scope-image', 'legacy-encoded-project-image', 'legacy-entity-private-image1',
      'legacy-history-cross-project-image',
      'legacy-history-only-orphan-image', 'legacy-mixed-encoded-project-image', 'legacy-multi-project-image',
      'legacy-orphan-history-image', 'legacy-page-cross-project-image', 'legacy-prefix-image', 'legacy-upper-project-image',
    ].sort());
    const description = await db.query('SELECT description FROM projects WHERE id = $1', [project.id]);
    assert.match(description.rows[0].description, new RegExp(classified.id));
    assert.doesNotMatch(description.rows[0].description, /legacy-project-image/);
    const pageForProject = await db.query('SELECT content, content_doc::text AS content_doc FROM project_pages WHERE id = $1', ['legacy-project-image-page']);
    assert.match(pageForProject.rows[0].content, new RegExp(classified.id));
    assert.match(pageForProject.rows[0].content_doc, new RegExp(classified.id));
    const historyForProject = await db.query('SELECT changes::text AS changes FROM project_history WHERE id = $1', ['legacy-project-image-history']);
    assert.match(historyForProject.rows[0].changes, new RegExp(classified.id));
    const encodedDescription = await db.query('SELECT description FROM projects WHERE id = $1', [project.id]);
    assert.match(encodedDescription.rows[0].description, /&#47;api\/attachments\/legacy-encoded-project-image/);
    assert.match(encodedDescription.rows[0].description, /&#47;api\/attachments\/legacy-mixed-encoded-project-image/);
    assert.match(encodedDescription.rows[0].description, /\/API\/attachments\/legacy-upper-project-image/);
    assert.match(encodedDescription.rows[0].description, /\/api\/attachments\/legacy-prefix-image\s/);
    assert.doesNotMatch(encodedDescription.rows[0].description, /\/api\/attachments\/legacy-prefix-image-extra/);
    const page = await db.query('SELECT content, content_doc::text AS content_doc FROM project_pages WHERE id = $1', ['legacy-page-cross-project']);
    assert.match(page.rows[0].content, /legacy-page-cross-project-image/);
    assert.match(page.rows[0].content_doc, /legacy-page-cross-project-image/);
    const history = await db.query('SELECT changes::text AS changes FROM project_history WHERE id = $1', ['legacy-history-cross-project']);
    assert.match(history.rows[0].changes, /legacy-history-cross-project-image/);
  } finally {
    await db.close();
  }
});

test('006_user_admin: promotes the oldest active user on an existing installation', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    await db.query(
      `INSERT INTO users (id, username, display_name, password_hash, auth_source, is_active, created_at)
       VALUES ('u_old', 'old', 'Old', NULL, 'local', TRUE, '2025-01-01T00:00:00.000Z'),
              ('u_new', 'new', 'New', NULL, 'local', TRUE, '2026-01-01T00:00:00.000Z')`
    );
    const sql = fs.readFileSync(
      path.join(__dirname, '..', 'server', 'db', 'migrations', '006_user_admin.sql'),
      'utf8'
    );
    await db.transaction((tx) => tx.exec(sql));
    const rows = await db.query('SELECT username, role FROM users ORDER BY username');
    assert.deepEqual(rows.rows, [
      { username: 'new', role: 'member' },
      { username: 'old', role: 'admin' },
    ]);
  } finally {
    await db.close();
  }
});


test('016_project_attachments: repairs a DB that recorded 012 before attachments.project_id existed', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    // Simulate the broken state: 012 is marked applied but the column is gone.
    await db.query('ALTER TABLE attachments DROP COLUMN project_id');
    await db.query("DELETE FROM schema_migrations WHERE id = '016_project_attachments'");
    await runMigrations({ transaction: db.transaction, query: db.query });
    const cols = await db.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name = 'attachments' AND column_name = 'project_id'"
    );
    assert.equal(cols.rows.length, 1);
  } finally {
    await db.close();
  }
});

test('DB-Migrator: refuses a database schema newer than the app', async () => {
  // Forward-only migrations: an old app must never touch a newer database.
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    await db.query("INSERT INTO schema_migrations (id) VALUES ('999_future')");
    await assert.rejects(
      () => runMigrations({ transaction: db.transaction, query: db.query }),
      /newer than this app supports/
    );
  } finally {
    await db.close();
  }
});

test('DB-Migrator: rolls back migration SQL when marker insertion fails, then applies once on retry', async () => {
  const db = createDatabase({ databaseUrl: '', pgliteDir: 'memory://' });
  try {
    await db.initSchema();
    await db.query("DELETE FROM schema_migrations WHERE id = '019_search_documents'");
    await db.query('DROP TABLE search_documents CASCADE');
    for (const [table, trigger] of [
      ['tasks', 'search_tasks_sync'], ['comments', 'search_comments_sync'], ['days', 'search_days_sync'],
      ['projects', 'search_projects_sync'], ['project_pages', 'search_project_pages_sync'],
      ['project_comments', 'search_project_comments_sync'], ['projects', 'search_project_membership_cleanup'],
    ]) await db.query(`DROP TRIGGER ${trigger} ON ${table}`);
    let injectFailure = true;
    const failingTransaction = (fn) => db.transaction((tx) => fn({
      exec: tx.exec,
      query: async (sql, params = []) => {
        if (injectFailure && sql.includes('INSERT INTO schema_migrations') && params[0] === '019_search_documents') {
          injectFailure = false;
          throw new Error('injected marker insert failure');
        }
        return tx.query(sql, params);
      },
    }));

    await assert.rejects(
      runMigrations({ transaction: failingTransaction, query: db.query }),
      /injected marker insert failure/
    );
    const rolledBackTable = await db.query("SELECT to_regclass('search_documents') AS name");
    const rolledBackMarker = await db.query("SELECT COUNT(*)::int AS n FROM schema_migrations WHERE id = '019_search_documents'");
    assert.equal(rolledBackTable.rows[0].name, null);
    assert.equal(rolledBackMarker.rows[0].n, 0);

    await runMigrations({ transaction: db.transaction, query: db.query });
    const retryTable = await db.query("SELECT to_regclass('search_documents') AS name");
    const retryMarker = await db.query("SELECT COUNT(*)::int AS n FROM schema_migrations WHERE id = '019_search_documents'");
    assert.equal(retryTable.rows[0].name, 'search_documents');
    assert.equal(retryMarker.rows[0].n, 1);
  } finally {
    await db.close();
  }
});


test('DB-Migrator: initSchema refuses a newer database on the normal start path', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mytodos-newer-schema-'));
  try {
    const db1 = createDatabase({ databaseUrl: '', pgliteDir: dir });
    await db1.initSchema();
    await db1.query("INSERT INTO schema_migrations (id) VALUES ('999_future')");
    await db1.close();

    const db2 = createDatabase({ databaseUrl: '', pgliteDir: dir });
    await assert.rejects(() => db2.initSchema(), /newer than this app supports/);
    await db2.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
