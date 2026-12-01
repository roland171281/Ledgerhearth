'use strict';

const { createDatabase } = require('../server/db');
const { createStore } = require('../server/store');

const LISTS = ['inbox', 'working', 'backlog', 'waiting', 'done'];
const TAGS = ['frontend', 'backend', 'ops', 'meeting', 'kunde', 'bug', 'idee'];

function pick(arr, i) { return arr[i % arr.length]; }
function isoDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

async function main() {
  const count = Number(process.argv[2] || 100);
  const userArg = process.argv[3]; // optional username
  const db = createDatabase();
  await db.initSchema();
  const store = createStore(db);
  try {
    let user;
    if (userArg) {
      user = await store.getUserByUsername(userArg);
      if (!user) throw new Error(`User nicht gefunden: ${userArg}`);
    } else {
      const r = await db.query('SELECT id, username, display_name FROM users ORDER BY created_at ASC LIMIT 1');
      user = r.rows[0];
      if (!user) throw new Error('Kein User in DB gefunden. Bitte erst Benutzer anlegen.');
    }
    console.log(`Seede ${count} Tasks für ${user.username} (${user.id})`);

    for (let i = 1; i <= count; i++) {
      const list = pick(LISTS, i + Math.floor(i / 7));
      const dayOffset = i % 14; // verteilt über letzte 2 Wochen
      const workDate = isoDaysAgo(dayOffset);
      const done = list === 'done';
      const createdAt = new Date(Date.now() - (i * 3600 * 1000)).toISOString();
      const completedAt = done ? new Date(Date.now() - ((i % 10) * 3600 * 1000)).toISOString() : null;
      const hasSubs = i % 3 === 0; // ~33%
      const hasComments = i % 4 === 0; // ~25%
      const hasWork = i % 2 === 0 || list === 'working' || list === 'done'; // viele mit Arbeit
      const tags = [pick(TAGS, i), ...(i % 5 === 0 ? [pick(TAGS, i + 2)] : [])];

      const task = await store.createTask(user.id, {
        title: `TEST-${String(i).padStart(3, '0')} ${pick(['API prüfen','UI bauen','Bugfix','Meeting vorbereiten','Doku schreiben','Deploy','Review','Kundenfeedback'], i)} #${i}`,
        list,
        done,
        createdAt,
        completedAt,
        waitingFor: list === 'waiting' ? pick(['Kunde','Freigabe','Externes Team','Lieferant'], i) : '',
        due: i % 6 === 0 ? isoDaysAgo(- (i % 10)) : '',
        note: i % 5 === 0 ? `<p>Notiz für Testaufgabe ${i}</p>` : '',
        priority: i % 7 === 0 ? (i % 3) + 1 : 0,
        tags,
        prevList: list === 'done' ? pick(['inbox','backlog','working'], i) : (list === 'working' ? 'backlog' : list),
      }, 'seed-script');

      if (!task) continue;

      if (hasSubs) {
        const subCount = (i % 3) + 1; // 1-3
        for (let s = 1; s <= subCount; s++) {
          await store.addSubtask(user.id, task.id, {
            title: `Unteraufgabe ${s} für TEST-${String(i).padStart(3, '0')}`,
            done: done ? s < subCount : s === 1 && i % 6 === 0,
            note: s % 2 === 0 ? `<p>Sub-Notiz ${s}</p>` : '',
          }, 'seed-script');
        }
      }

      if (hasComments) {
        const cCount = (i % 2) + 1; // 1-2
        for (let c = 1; c <= cCount; c++) {
          const d = new Date(workDate + 'T' + String(8 + c).padStart(2, '0') + ':' + String((i * 3) % 60).padStart(2, '0') + ':00');
          await store.addComment(user.id, task.id, {
            text: `Kommentar ${c} zu TEST-${String(i).padStart(3, '0')} (${pick(['Fortschritt','Blocker','Abstimmung','Erledigt'], i + c)})`,
            createdAt: d.toISOString(),
          });
        }
      }

      if (hasWork) {
        await store.setWorkLog(user.id, task.id, workDate, ((i % 8) + 1) * 0.5, 'seed-script');
        if (i % 10 === 0) {
          await store.setWorkLog(user.id, task.id, isoDaysAgo((dayOffset + 1) % 14), 1, 'seed-script');
        }
      }
    }

    const r = await db.query('SELECT COUNT(*)::int AS cnt FROM tasks WHERE user_id = $1', [user.id]);
    console.log(`Fertig. Tasks für User jetzt: ${r.rows[0].cnt}`);
  } finally {
    await db.close();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
