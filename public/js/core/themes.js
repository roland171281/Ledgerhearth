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
    preview: { bg: '#f4f2ee', card: '#ffffff', accent: '#4a7dff', text: '#2c2f36' },
  },
  {
    id: 'dark',
    label: 'Dunkel',
    mode: 'dark',
    preview: { bg: '#1a1c22', card: '#23262d', accent: '#5b8cff', text: '#d7dade' },
  },
  {
    id: 'warm',
    label: 'Warm',
    mode: 'light',
    preview: { bg: '#f3ead9', card: '#fffaf0', accent: '#b35c2e', text: '#3d3429' },
  },
  {
    id: 'nord',
    label: 'Nord',
    mode: 'dark',
    preview: { bg: '#1e2633', card: '#273142', accent: '#88c0d0', text: '#d8e2f0' },
  },
  {
    id: 'contrast',
    label: 'Hoher Kontrast',
    mode: 'light',
    preview: { bg: '#ffffff', card: '#ffffff', accent: '#0033cc', text: '#000000' },
  },
];

export const DEFAULT_THEME = 'light';

export function getTheme(id) {
  return THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === DEFAULT_THEME);
}
