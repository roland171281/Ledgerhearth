'use strict';

import { tr } from '../core/format.js';

function askConfirm(msg, onYes, yesLabel = 'OK', noLabel) {
  document.querySelector('.confirm-backdrop')?.remove();
  const d = document.createElement('div');
  d.className = 'confirm-backdrop';
  d.innerHTML = `
    <div class="confirm-box">
      <div class="msg"></div>
      <div class="confirm-btns">
        <button class="c-no"></button>
        <button class="c-yes"></button>
      </div>
    </div>
  `;
  d.querySelector('.c-yes').textContent = yesLabel;
  d.querySelector('.c-no').textContent = noLabel || tr('Abbrechen');
  d.querySelector('.msg').textContent = msg;
  document.body.appendChild(d);
  const close = () => d.remove();
  d.querySelector('.c-no').onclick = close;
  d.querySelector('.c-yes').onclick = () => { close(); onYes(); };
  d.addEventListener('mousedown', (e) => { if (e.target === d) close(); });
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Enter') { e.preventDefault(); close(); onYes(); }
  });
  d.querySelector('.c-yes').focus();
}

/* ---------- Unteraufgaben ---------- */
export { askConfirm };
