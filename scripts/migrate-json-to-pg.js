#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      out[key] = val;
    }
  }
  return out;
}

function rewriteAppImgUrls(html, urlMap) {
  if (!html || typeof html !== 'string') return html || '';
  return html.replace(/appimg:\/\/\/?([^"'\s<>]+)/g, (full, rawName) => {
    const clean = path.basename(decodeURIComponent(rawName));
    return urlMap.get(clean) || full;
  });
}

async function migrateJsonToStore(store, db, { userId, data, attachmentsDir }) {
  const urlMap = new Map();

  // 1. Vorhandene Attachments des Users laden (für Idempotenz)
  const existingAtts = await db.query(
    'SELECT id, filename FROM attachments WHERE user_id = $1',
    [userId]
  );
  for (const row of existingAtts.rows) {
    urlMap.set(row.filename, `/api/attachments/${row.id}`);
  }

  let attImported = 0;
  if (attachmentsDir && fs.existsSync(attachmentsDir)) {
    for (const file of fs.readdirSync(attachmentsDir)) {
      const fullPath = path.join(attachmentsDir, file);
      if (!fs.statSync(fullPath).isFile()) continue;
      if (urlMap.has(file)) continue;
      const ext = path.extname(file).toLowerCase();
      const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
      const saved = await store.saveAttachment(userId, {
        filename: file,
        mime,
        buffer: fs.readFileSync(fullPath),
      });
      urlMap.set(file, saved.url);
      attImported++;
    }
  }

  // 2. Tag-Registry importieren
  let tagsImported = 0;
  for (const g of data.tags || []) {
    const name = await store.createTag(userId, g);
    if (name) tagsImported++;
  }

  // 3. Aufgaben importieren (überspringt bereits existierende IDs)
  const existingTasks = await db.query('SELECT id FROM tasks WHERE user_id = $1', [userId]);
  const existingTaskIds = new Set(existingTasks.rows.map((r) => r.id));

  let tasksImported = 0;
  for (const raw of data.tasks || []) {
    if (existingTaskIds.has(raw.id)) continue;

    // Altes working-Flag + done-Migration wie in app.js init()
    let list = raw.list || 'inbox';
    let prevList = raw.prevList;
    if (raw.working) {
      prevList = list === 'working' ? (prevList || 'backlog') : list;
      list = 'working';
    }
    if (raw.done && list !== 'done') {
      prevList = list;
      list = 'done';
    }

    const subtasks = (raw.subtasks || []).map((s) => ({
      ...s,
      note: rewriteAppImgUrls(s.note || '', urlMap),
    }));

    await store.createTask(userId, {
      id: raw.id,
      title: raw.title || '',
      list,
      done: !!raw.done || list === 'done',
      createdAt: raw.createdAt || new Date().toISOString(),
      completedAt: raw.completedAt || null,
      waitingFor: raw.waitingFor || '',
      due: raw.due || '',
      note: rewriteAppImgUrls(raw.note || '', urlMap),
      tags: raw.tags || [],
      priority: raw.priority || 0,
      prevList,
      workDays: raw.workDays || [],
      workHours: raw.workHours || {},
      subtasks,
      comments: raw.comments || [],
    });
    tasksImported++;
  }

  // 4. Tagebuch (Notizen + Sonstiges) importieren
  let daysImported = 0;
  let extrasImported = 0;
  const existingExtras = await db.query('SELECT id FROM day_extras WHERE user_id = $1', [userId]);
  const existingExtraIds = new Set(existingExtras.rows.map((r) => r.id));

  for (const [dateStr, day] of Object.entries(data.days || {})) {
    if (day && typeof day.notes === 'string' && day.notes.trim()) {
      await store.setDayNotes(userId, dateStr, rewriteAppImgUrls(day.notes, urlMap));
      daysImported++;
    }
    for (const ex of (day && day.extras) || []) {
      if (existingExtraIds.has(ex.id)) continue;
      await store.addExtra(userId, dateStr, {
        id: ex.id,
        title: ex.title || '',
        hours: ex.hours || 0,
      });
      extrasImported++;
    }
  }

  return { attImported, tagsImported, tasksImported, daysImported, extrasImported };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const username = args.user;
  const password = args.password;
  const dataFile = path.resolve(args.file || path.join(process.cwd(), 'data', 'data.json'));
  const attachmentsDir = path.resolve(args.attachments || path.join(path.dirname(dataFile), 'attachments'));

  if (!username) {
    console.error('Verwendung: node scripts/migrate-json-to-pg.js --user <username> [--password <pw>] [--file data/data.json] [--attachments data/attachments]');
    process.exit(1);
  }
  if (!fs.existsSync(dataFile)) {
    console.error('Datei nicht gefunden:', dataFile);
    process.exit(1);
  }

  const rawData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  const db = createDatabase();
  await db.initSchema();
  const store = createStore(db);

  try {
    let user = await store.getUserByUsername(username);
    if (!user) {
      if (!password) {
        throw new Error(`Benutzer "${username}" existiert nicht. Bitte --password angeben oder vorher create-user.js ausführen.`);
      }
      user = await store.createUser({ username, password, displayName: username });
      console.log(`Benutzer "${user.username}" neu angelegt.`);
    }

    const stats = await migrateJsonToStore(store, db, {
      userId: user.id,
      data: rawData,
      attachmentsDir,
    });

    console.log('Migration abgeschlossen:', stats);
  } finally {
    await db.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Migration fehlgeschlagen:', err.message);
    process.exit(1);
  });
}

module.exports = { migrateJsonToStore, rewriteAppImgUrls };
