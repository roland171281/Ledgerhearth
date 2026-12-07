'use strict';

let ktTipEl = null;
let ktTipTimer = null;
function hideKtTip() {
  clearTimeout(ktTipTimer);
  ktTipTimer = null;
  ktTipEl?.classList.remove('show');
}
function showKtTip(anchor, text) {
  if (!ktTipEl) {
    ktTipEl = document.createElement('div');
    ktTipEl.className = 'kt-tip';
    document.body.appendChild(ktTipEl);
  }
  ktTipEl.textContent = text;
  ktTipEl.classList.add('show');
  const a = anchor.getBoundingClientRect();
  const t = ktTipEl.getBoundingClientRect();
  let top = a.bottom + 6;
  if (top + t.height > window.innerHeight - 8) top = Math.max(8, a.top - t.height - 6);
  const left = Math.min(Math.max(8, a.left), window.innerWidth - t.width - 8);
  ktTipEl.style.top = top + 'px';
  ktTipEl.style.left = left + 'px';
}

function showKtTipSoon(anchor, text, delay = 550) {
  clearTimeout(ktTipTimer);
  ktTipTimer = setTimeout(() => showKtTip(anchor, text), delay);
}

export { hideKtTip, showKtTip, showKtTipSoon };
