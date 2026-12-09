'use strict';

import { iconSvg } from '../core/icons.js';
import { tr, i18n, fmtHours, todayStr, localDateStr, $ } from '../core/format.js';
import { isoWeek } from '../core/dates.js';
import { selectToday } from '../core/today.js';

export function createSidebar({ getData, getView, setView, render, tasksIn, dayTasks, dayHours, allTagCounts, LISTS, resetFilters }) {
let navFadeObserver = null;
const DIARY_COLLAPSED_KEY = 'mytodos.diaryCollapsed.v1';
let diaryCollapsed = true;
try {
  const stored = localStorage.getItem(DIARY_COLLAPSED_KEY);
  if (stored !== null) diaryCollapsed = stored === '1';
} catch { /* ignore */ }

function renderNav() {
  const currentView = getView();
  const today = todayStr();
  const nav = $('#nav');
  nav.innerHTML = '';

  const navTop = document.createElement('div');
  navTop.className = 'nav-top';
  nav.appendChild(navTop);
  const navScroll = document.createElement('div');
  navScroll.className = 'nav-scroll';
  navScroll.id = 'nav-diary-days';
  const navBottom = document.createElement('div');
  navBottom.className = 'nav-bottom';

  const addItem = (l, parent = navTop) => {
    const el = document.createElement('div');
    const isToday = l.id === 'today';
    const isActive = (currentView.type === 'list' && currentView.list === l.id) ||
                     (currentView.type === 'kanban' && l.id === 'kanban') ||
                     (isToday && currentView.type === 'day' && currentView.date === today);
    el.className = 'nav-item' + (isActive ? ' active' : '');
    let count = '';
    if (l.id === 'kanban') {
      const open = tasksIn('inbox').length + tasksIn('working').length +
                   tasksIn('backlog').length + tasksIn('waiting').length;
      count = `<span class="count">${open}</span>`;
    } else if (isToday) {
      count = `<span class="count">${selectToday(getData().tasks, today).total}</span>`;
    } else {
      count = `<span class="count">${tasksIn(l.id).length}</span>`;
    }
    el.innerHTML = `<span class="icon">${iconSvg(l.icon, `icon-${l.color} nav-icon`)}</span>${l.name}${count}`;
    el.dataset.list = l.id;
    el.dataset.nav = l.id;
    el.dataset.testid = 'nav-' + l.id;
    el.id = 'nav-' + l.id;
    el.onclick = () => {
      if (l.id === 'kanban') { setView({ type: 'kanban' }); resetFilters(); }
      else if (isToday) { setView({ type: 'day', date: today }); resetFilters(); }
      else { setView({ type: 'list', list: l.id }); resetFilters(); }
      render();
    };
    if (l.id !== 'kanban' && !isToday) {
      el.classList.add('drop-target'); // Drop-Ziel für manuelles Drag&Drop
    }
    parent.appendChild(el);
  };

  // Top: HEUTE, INBOX, WORKING ON
  addItem({ id: 'today', name: 'HEUTE', icon: 'sun', color: 'today' });
  addItem(LISTS.find((l) => l.id === 'inbox'));
  addItem(LISTS.find((l) => l.id === 'working'));

  // Divider, then the "Diary" heading with a rule, below it the scrollable day area
  const topSep = document.createElement('div');
  topSep.className = 'nav-top-sep';
  nav.appendChild(topSep);
  const diaryHeadRow = document.createElement('div');
  diaryHeadRow.className = 'nav-diary-head-row';
  const diaryHead = document.createElement('button');
  diaryHead.type = 'button';
  diaryHead.className = 'nav-diary-head';
  diaryHead.setAttribute('aria-expanded', String(!diaryCollapsed));
  diaryHead.setAttribute('aria-controls', 'nav-diary-days');
  diaryHead.title = tr('Tagebuch ein-/ausklappen');
  diaryHead.innerHTML = `${iconSvg('chevron-right', 'nav-diary-chevron')}<span>${tr('Tagebuch')}</span>`;
  const diaryActions = document.createElement('div');
  diaryActions.className = 'nav-diary-actions';
  const overviewBtn = document.createElement('button');
  overviewBtn.type = 'button';
  overviewBtn.id = 'nav-diary-overview';
  overviewBtn.dataset.testid = 'nav-diary-overview';
  overviewBtn.className = 'nav-diary-icon-btn';
  overviewBtn.title = tr('Tagebuch-Übersicht öffnen');
  overviewBtn.setAttribute('aria-label', tr('Tagebuch-Übersicht öffnen'));
  overviewBtn.innerHTML = iconSvg('layout-dashboard', 'icon-diary-nav button-icon');
  overviewBtn.onclick = () => { setView({ type: 'diary' }); render(); };
  const weekBtn = document.createElement('button');
  weekBtn.type = 'button';
  weekBtn.className = 'nav-week-btn' + (currentView.type === 'week' ? ' active' : '');
  weekBtn.innerHTML = iconSvg('calendar-days', 'icon-diary-nav button-icon');
  weekBtn.title = tr('Wochenansicht öffnen');
  weekBtn.setAttribute('aria-label', tr('Wochenansicht öffnen'));
  weekBtn.onclick = (e) => { e.stopPropagation(); setView({ type: 'week', date: todayStr() }); render(); };
  diaryActions.append(overviewBtn, weekBtn);
  diaryHeadRow.append(diaryHead, diaryActions);
  nav.appendChild(diaryHeadRow);
  nav.appendChild(navScroll);
  // i = -1 -> also the next day (forward planning)
  let weekGroup = null;
  let weekGroupIndex = 0;
  let lastWeek = null;
  // i = -1 -> also the next day (forward planning); render generously,
  // only as much is visible as fits the height (grows with the window)
  for (let i = -1; i < 59; i++) {
    const d = new Date(); d.setDate(d.getDate() - i);
    const dateStr = localDateStr(d);
    const week = isoWeek(dateStr);
    if (week !== lastWeek) {
      weekGroup = document.createElement('div');
      weekGroup.className = 'nav-week';
      weekGroup.dataset.weekTint = String((weekGroupIndex % 4) + 1);
      const kwLabel = document.createElement('div');
      kwLabel.className = 'nav-week-kw';
      kwLabel.textContent = tr('KW {week}', { week });
      weekGroup.appendChild(kwLabel);
      navScroll.appendChild(weekGroup);
      weekGroupIndex++;
      lastWeek = week;
    }
    const { done, worked } = dayTasks(dateStr);
    const touched = new Set([...done, ...worked]);
    const hours = dayHours(dateStr);
    const extraCount = ((getData().days[dateStr] || {}).extras || []).length;
    const count = touched.size + extraCount;
    const empty = hours === 0 && count === 0;
    const sub = document.createElement('div');
    sub.className = 'nav-sub nav-day' + (i === 0 ? ' today' : '') + (currentView.type === 'day' && currentView.date === dateStr && dateStr !== today ? ' active' : '');
    const wd = i18n.formatWeekdayShort(d).replace('.', '').toUpperCase();
    const ddmm = i18n.formatDateShort(localDateStr(d));
    const stat = empty ? '—' : `<span class="n-hrs">${iconSvg('clock', 'icon-nav-clock')}${fmtHours(hours).replace(/h$/, ' h')}</span> · <span class="n-cnt">${count}</span>`;
    sub.innerHTML = `<span class="d-wd">${wd}</span>` +
      `<span class="d-date">${ddmm}</span>` +
      `<span class="n${empty ? ' zero' : ''}" title="Gebuchte Stunden / erledigte oder bearbeitete Aufgaben & Sonstiges">${stat}</span>`;
    if (i === 0) sub.title = tr('Heute');
    sub.onclick = () => { setView({ type: 'day', date: dateStr }); render(); };
    weekGroup.appendChild(sub);
  }
  const allDays = document.createElement('div');
  allDays.className = 'nav-sub nav-alldays';
  allDays.textContent = tr('alle Tage …');
  allDays.onclick = () => { setView({ type: 'diary' }); render(); };
  nav.appendChild(allDays);

  const applyDiaryCollapsed = () => {
    navScroll.hidden = diaryCollapsed;
    allDays.hidden = diaryCollapsed;
    diaryHead.setAttribute('aria-expanded', String(!diaryCollapsed));
  };
  diaryHead.onclick = () => {
    diaryCollapsed = !diaryCollapsed;
    try { localStorage.setItem(DIARY_COLLAPSED_KEY, diaryCollapsed ? '1' : '0'); } catch { /* ignore */ }
    applyDiaryCollapsed();
    if (!diaryCollapsed) requestAnimationFrame(updateDayFade);
  };
  applyDiaryCollapsed();

  const updateDayFade = () => {
    const overflow = navScroll.scrollHeight > navScroll.clientHeight + 1;
    const atBottom = navScroll.scrollTop + navScroll.clientHeight >= navScroll.scrollHeight - 2;
    navScroll.classList.toggle('fade', overflow && !atBottom);
  };
  navScroll.addEventListener('scroll', updateDayFade, { passive: true });
  if (navFadeObserver) navFadeObserver.disconnect();
  navFadeObserver = new ResizeObserver(updateDayFade);
  navFadeObserver.observe(navScroll);
  requestAnimationFrame(updateDayFade);

  // Bottom (above the theme button), reversed order: OVERVIEW first, DONE directly above the theme button
  nav.appendChild(navBottom);
  addItem(LISTS.find((l) => l.id === 'kanban'), navBottom);
  addItem(LISTS.find((l) => l.id === 'backlog'), navBottom);
  addItem(LISTS.find((l) => l.id === 'waiting'), navBottom);
  addItem(LISTS.find((l) => l.id === 'done'), navBottom);

  // Tag management (below DONE)
  const tagsItem = document.createElement('div');
  tagsItem.className = 'nav-item' + (currentView.type === 'tags' ? ' active' : '');
  tagsItem.dataset.nav = 'tags';
  tagsItem.dataset.testid = 'nav-tags';
  tagsItem.id = 'nav-tags';
  tagsItem.innerHTML = `<span class="icon">${iconSvg('tag', 'icon-tags nav-icon')}</span>TAGS<span class="count">${allTagCounts().length}</span>`;
  tagsItem.onclick = () => { setView({ type: 'tags' }); render(); };
  navBottom.appendChild(tagsItem);
}

/* Sorting: priority (critical = P1 first), then age */

  return renderNav;
}
