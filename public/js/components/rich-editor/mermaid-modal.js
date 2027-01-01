'use strict';

/** Mermaid zoom modal with local svg-pan-zoom loading and Escape handling. */

async function ensureSvgPanZoom() {
  if (window.svgPanZoom) return window.svgPanZoom;
  if (window.__mytodosSvgPanZoomPromise) return window.__mytodosSvgPanZoomPromise;
  window.__mytodosSvgPanZoomPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'vendor/svg-pan-zoom/svg-pan-zoom.min.js';
    script.async = true;
    script.onload = () => resolve(window.svgPanZoom);
    script.onerror = () => reject(new Error('svg-pan-zoom konnte nicht geladen werden'));
    document.head.appendChild(script);
  });
  return window.__mytodosSvgPanZoomPromise;
}

function closeModal() {
  const modal = document.getElementById('mermaid-modal');
  if (!modal || modal.hidden) return;
  if (modal.__pz) {
    try { modal.__pz.destroy(); } catch { /* ignore */ }
    modal.__pz = null;
  }
  const body = modal.querySelector('[data-mm="body"]');
  if (body) body.innerHTML = '';
  modal.hidden = true;
  document.body.classList.remove('mermaid-modal-open');
  const returnFocus = modal.__returnFocus;
  modal.__returnFocus = null;
  if (returnFocus?.isConnected && !modal.contains(returnFocus)) returnFocus.focus({ preventScroll: true });
}

function ensureModal() {
  let modal = document.getElementById('mermaid-modal');
  if (modal) return modal;
  modal = document.createElement('div');
  modal.id = 'mermaid-modal';
  modal.className = 'mermaid-modal';
  modal.hidden = true;
  modal.innerHTML = `
    <div class="mermaid-modal-backdrop" data-mm="close"></div>
    <div class="mermaid-modal-dialog" role="dialog" aria-modal="true" aria-label="Diagramm">
      <div class="mermaid-modal-bar">
        <span class="mermaid-modal-title">Diagramm</span>
        <div class="mermaid-modal-actions">
          <button type="button" class="mermaid-modal-btn" data-mm="zin" title="Vergrößern">+</button>
          <button type="button" class="mermaid-modal-btn" data-mm="zout" title="Verkleinern">−</button>
          <button type="button" class="mermaid-modal-btn" data-mm="reset" title="Zurücksetzen">Reset</button>
          <button type="button" class="mermaid-modal-btn mermaid-modal-close" data-mm="close" title="Schließen">✕</button>
        </div>
      </div>
      <div class="mermaid-modal-body" data-mm="body"></div>
    </div>`;
  document.body.appendChild(modal);
  modal.addEventListener('click', (event) => {
    const button = event.target.closest('[data-mm]');
    if (!button) return;
    const action = button.getAttribute('data-mm');
    if (action === 'close') closeModal();
    else if (action === 'zin') modal.__pz?.zoomIn();
    else if (action === 'zout') modal.__pz?.zoomOut();
    else if (action === 'reset' && modal.__pz) {
      modal.__pz.resetZoom();
      modal.__pz.center();
      modal.__pz.fit();
    }
  });
  modal.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || modal.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    closeModal();
  }, true);
  return modal;
}

/** Opens an SVG in the zoom modal and initializes pan/zoom when available. */
export async function openMermaidModal(svgHtml) {
  const modal = ensureModal();
  modal.__returnFocus = document.activeElement;
  const body = modal.querySelector('[data-mm="body"]');
  if (modal.__pz) {
    try { modal.__pz.destroy(); } catch { /* ignore */ }
    modal.__pz = null;
  }
  body.innerHTML = svgHtml;
  const svg = body.querySelector('svg');
  modal.hidden = false;
  modal.querySelector('.mermaid-modal-close')?.focus();
  document.body.classList.add('mermaid-modal-open');
  if (!svg) return;
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  svg.style.width = '100%';
  svg.style.height = '100%';
  svg.style.maxWidth = 'none';
  try {
    const panZoom = await ensureSvgPanZoom();
    if (modal.hidden) return;
    modal.__pz = panZoom(svg, {
      zoomEnabled: true,
      controlIconsEnabled: false,
      fit: true,
      center: true,
      minZoom: 0.2,
      maxZoom: 20,
    });
    modal.__pz.resize();
    modal.__pz.fit();
    modal.__pz.center();
  } catch (error) {
    console.error('[mermaid zoom]', error);
  }
}
