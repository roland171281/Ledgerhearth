'use strict';

/**
 * Curated color themes. Keep this list in sync with SUPPORTED_THEMES on the
 * server and with the `body[data-theme="..."]` blocks in tokens.css.
 */
export const THEMES = [
  {
    id: 'light',
    label: 'Hell',
    mode: 'light',
    preview: { bg: '#f4f2ee', card: '#ffffff', accent: '#4a7dff', text: '#2c2f36', calendar: '#67e8f9', icon: '#0369a1' },
  },
  {
    id: 'dark',
    label: 'Dunkel',
    mode: 'dark',
    preview: { bg: '#1a1c22', card: '#23262d', accent: '#5b8cff', text: '#d7dade', calendar: '#67e8f9', icon: '#7dd3fc' },
  },
  {
    id: 'warm',
    label: 'Warm',
    mode: 'light',
    preview: { bg: '#f3ead9', card: '#fffaf0', accent: '#b35c2e', text: '#3d3429', calendar: '#a85b2a', icon: '#4b6f8a' },
  },
  {
    id: 'nord',
    label: 'Nord',
    mode: 'dark',
    preview: { bg: '#1e2633', card: '#273142', accent: '#88c0d0', text: '#d8e2f0', calendar: '#88c0d0', icon: '#7dd3fc' },
  },
  {
    id: 'ozean',
    label: 'Ozean',
    mode: 'light',
    preview: { bg: '#e8f5f6', card: '#ffffff', accent: '#0f7c8c', text: '#16343c', calendar: '#2aa7b8', icon: '#0f7c8c' },
  },
  {
    id: 'wald',
    label: 'Wald',
    mode: 'light',
    preview: { bg: '#edf3e8', card: '#fbfdf8', accent: '#3f7d4e', text: '#243326', calendar: '#6b9b5e', icon: '#3f7d4e' },
  },
  {
    id: 'mitternacht',
    label: 'Mitternacht',
    mode: 'dark',
    preview: { bg: '#171326', card: '#211a36', accent: '#a78bfa', text: '#e4def5', calendar: '#a78bfa', icon: '#c4b5fd' },
  },
  {
    id: 'rose',
    label: 'Rosé',
    mode: 'light',
    preview: { bg: '#f8eef0', card: '#fff9fa', accent: '#b84a6a', text: '#3d2b31', calendar: '#d97a96', icon: '#b84a6a' },
  },
  {
    id: 'contrast',
    label: 'Hoher Kontrast',
    mode: 'light',
    preview: { bg: '#ffffff', card: '#ffffff', accent: '#0033cc', text: '#000000', calendar: '#0033cc', icon: '#003b5c' },
  },
];

export const DEFAULT_THEME = 'light';

export function getTheme(id) {
  return THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === DEFAULT_THEME);
}
