'use strict';

import { tr } from '../core/format.js';

function askConfirm(msg, onYes, yesLabel = 'OK', noLabel) {
  const returnFocus = document.activeElement;
  // Only replace another confirmation dialog. Settings/account overlays also use
  // `.confirm-backdrop` for their shared backdrop styling and must stay open.
  document.querySelector('.confirm-dialog-backdrop')?.remove();
  const d = document.createElement('div');
  d.className = 'confirm-backdrop confirm-dialog-backdrop';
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
  const close = () => {
    d.remove();
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  };
  d.querySelector('.c-no').onclick = close;
  d.querySelector('.c-yes').onclick = () => { close(); onYes(); };
  d.addEventListener('mousedown', (e) => { if (e.target === d) close(); });
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); close(); onYes(); }
  });
  d.querySelector('.c-yes').focus();
}

/* ---------- Subtasks ---------- */
export { askConfirm };
