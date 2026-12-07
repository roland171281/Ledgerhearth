'use strict';

let suppressNextClick = false;

export function setSuppressNextClick(value) { suppressNextClick = !!value; }
export function consumeSuppressClick() {
  if (!suppressNextClick) return false;
  suppressNextClick = false;
  return true;
}
