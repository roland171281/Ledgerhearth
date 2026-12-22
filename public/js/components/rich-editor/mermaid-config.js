'use strict';

/** Mermaid loader, theme configuration and theme-change observation. */

let mermaidReady = null;
let themeObserver = null;
let currentThemeKey = null;

function config() {
  const styles = getComputedStyle(document.body);
  const value = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  const dark = document.body.classList.contains('dark');
  return {
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    themeVariables: {
      background: value('--card', dark ? '#23262d' : '#ffffff'),
      mainBkg: value('--card', dark ? '#23262d' : '#ffffff'),
      textColor: value('--text', dark ? '#d7dade' : '#2c2f36'),
      primaryColor: value('--chip-blue-bg', dark ? '#273142' : '#e8edff'),
      primaryTextColor: value('--chip-blue-text', dark ? '#d8e2f0' : '#3459c0'),
      primaryBorderColor: value('--accent', dark ? '#5b8cff' : '#4a7dff'),
      secondaryColor: value('--chip-green-bg', dark ? '#1f3b30' : '#e7f6ee'),
      tertiaryColor: value('--chip-amber-bg', dark ? '#3a3220' : '#fff3d6'),
      lineColor: value('--muted', dark ? '#9aa0a8' : '#8a8f98'),
      border1: value('--border', dark ? '#35393f' : '#e3e0d8'),
      border2: value('--border', dark ? '#35393f' : '#e3e0d8'),
      clusterBkg: value('--hover', dark ? '#262a31' : '#eceae4'),
      clusterBorder: value('--border', dark ? '#35393f' : '#e3e0d8'),
      edgeLabelBackground: value('--card', dark ? '#23262d' : '#ffffff'),
      fontFamily: value('--font-family', 'inherit'),
    },
  };
}

function initialize(mermaid) {
  if (mermaid.__mytodosInit) return;
  mermaid.initialize(config());
  mermaid.__mytodosInit = true;
}

/** Loads and initializes the local Mermaid bundle once. */
export async function ensureMermaid() {
  if (window.mermaid) {
    initialize(window.mermaid);
    return window.mermaid;
  }
  if (!mermaidReady) {
    mermaidReady = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'vendor/mermaid/mermaid.min.js';
      script.async = true;
      script.onload = () => resolve(window.mermaid);
      script.onerror = () => reject(new Error('Mermaid konnte nicht geladen werden'));
      document.head.appendChild(script);
    }).then((mermaid) => {
      initialize(mermaid);
      return mermaid;
    });
  }
  return mermaidReady;
}

/** Re-initializes Mermaid and invalidates previews when the app theme changes. */
export function watchMermaidTheme(mermaid, onThemeChange) {
  if (themeObserver) return;
  const key = () => `${document.body.dataset.theme || ''}|${document.body.classList.contains('dark')}`;
  currentThemeKey = key();
  themeObserver = new MutationObserver(() => {
    if (key() === currentThemeKey) return;
    currentThemeKey = key();
    mermaid.__mytodosInit = false;
    initialize(mermaid);
    document.querySelectorAll('pre[data-mermaid-src]').forEach((pre) => delete pre.dataset.mermaidSrc);
    onThemeChange();
  });
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-theme', 'class'] });
}
