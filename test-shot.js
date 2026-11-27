// Test-Skript: befüllt Demo-Daten und macht Screenshots aller Views
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { setupIpc } = require('./ipc');

app.whenReady().then(async () => {
  setupIpc();
  const win = new BrowserWindow({
    width: 1280, height: 860, show: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true },
  });
  await win.loadFile('index.html');
  await new Promise((r) => setTimeout(r, 800));

  const snap = async (name) => {
    await new Promise((r) => setTimeout(r, 400));
    const img = await win.webContents.capturePage();
    fs.writeFileSync('/tmp/mytodos-' + name + '.png', img.toPNG());
    console.log('shot:', name);
  };

  await win.webContents.executeJavaScript(`
    (function(){
      if (!data.tasks.length) {
        const t1 = addTask('Steuerunterlagen sortieren', 'backlog');
        t1.priority = 9; t1.tags = ['verwaltung', 'finanzen'];
        const t2 = addTask('Anruf Versicherung: Kfz-Wechsel klären', 'waiting');
        t2.waitingFor = 'Versicherung'; t2.tags = ['telefon', 'auto'];
        const t3 = addTask('Einkauf: Kaffee, Milch, Brot', 'inbox');
        t2.waitingFor = 'Versicherung';
        t2.note = '<p>Status klären, Unterlagen liegen im Ordner <b>2025</b>.</p>';
        t3.done = true; t3.completedAt = new Date().toISOString();
        // WORKING-ON-Demo: Steuer-Aufgabe in Arbeit, gestern + heute daran gearbeitet
        const y = new Date(); y.setDate(y.getDate() - 1);
        const yStr = y.getFullYear()+'-'+String(y.getMonth()+1).padStart(2,'0')+'-'+String(y.getDate()).padStart(2,'0');
        t1.working = true; t1.workDays = [yStr, new Date().toISOString().slice(0,10)];
        render();
      }
      return 'ok';
    })()
  `);
  await snap('1-inbox');

  // Drag&Drop-Test (mausbasiert): Aufgabe auf den BACKLOG-Navi-Eintrag ziehen
  const dndResult = await win.webContents.executeJavaScript(`
    (function(){
      view = {type:'list', list:'working'}; render();
      const t = data.tasks.find(x => x.list === 'working' && !x.done);
      const before = t.list;
      const row = [...document.querySelectorAll('.task')][0];
      const target = [...document.querySelectorAll('.nav-item')].find(n => n.textContent.includes('BACKLOG'));
      const r = target.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
      row.dispatchEvent(new MouseEvent('mousedown', opts));
      document.dispatchEvent(new MouseEvent('mousemove', { ...opts, clientX: x + 5, clientY: y - 5 }));
      const hadGhost = !!document.querySelector('.drag-ghost');
      const hadHighlight = target.classList.contains('drag-over');
      document.dispatchEvent(new MouseEvent('mouseup', opts));
      return 'vorher: ' + before + ' -> nachher: ' + t.list + ' | Ghost: ' + hadGhost + ', Highlight: ' + hadHighlight;
    })()
  `);
  console.log('dnd:', dndResult);
  await snap('1b-after-drop');
  await win.webContents.executeJavaScript(`view={type:'list',list:'backlog'}; render()`);
  await snap('2-backlog');
  await win.webContents.executeJavaScript(`view={type:'list',list:'waiting'}; render()`);
  await snap('3-waiting');
  await win.webContents.executeJavaScript(`
    (function(){ const t=data.tasks.find(t=>t.title.includes('Versicherung'));
      view={type:'detail',id:t.id}; render(); return 'ok'; })()
  `);
  await snap('4-detail');

  // Bild einfügen (simuliert Paste): Canvas -> Blob -> insertImageFile
  const imgResult = await win.webContents.executeJavaScript(`
    (async function(){
      const t = data.tasks.find(t=>t.title.includes('Versicherung'));
      view = {type:'detail', id:t.id}; render();
      const c = document.createElement('canvas');
      c.width = 600; c.height = 300;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#4a7dff'; ctx.fillRect(0,0,600,300);
      ctx.fillStyle = '#fff'; ctx.font = 'bold 40px sans-serif';
      ctx.fillText('Test-Bild (Paste-Simulation)', 40, 160);
      const blob = await new Promise(r => c.toBlob(r, 'image/png'));
      const file = new File([blob], 'test.png', {type:'image/png'});
      const ed = document.querySelector('.editor');
      ed.innerHTML += '<p>Screenshot vom Sachverhalt:</p>';
      await insertImageFile(file, (html) => { ed.innerHTML += html; });
      // oninput-Event triggern, damit der Editor speichert
      ed.dispatchEvent(new Event('input'));
      return 'ok';
    })()
  `);
  console.log('image insert:', imgResult);
  await snap('4b-detail-image');
  await win.webContents.executeJavaScript(`view={type:'diary'}; render()`);
  await snap('5-diary');
  await win.webContents.executeJavaScript(`
    (function(){ const d=new Date();
      const s=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
      view={type:'day',date:s}; render(); return 'ok'; })()
  `);
  await snap('6-day');

  console.log('done');
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
