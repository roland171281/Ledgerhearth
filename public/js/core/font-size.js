'use strict';

export const FONT_SIZES = [
  { id: 'small', label: 'Klein', scale: 0.9 },
  { id: 'normal', label: 'Normal', scale: 1 },
  { id: 'large', label: 'Groß', scale: 1.12 },
  { id: 'xlarge', label: 'Sehr groß', scale: 1.25 },
];

export const DEFAULT_FONT_SIZE = 'normal';

export function getFontSize(id) {
  return FONT_SIZES.find((s) => s.id === id) || FONT_SIZES.find((s) => s.id === DEFAULT_FONT_SIZE);
}
