/**
 * How far someone pinched in, from 1. Safari's `scale` has its page zoom in it
 * as well.
 */
export function getPinch() {
  const width = window.visualViewport?.width ?? Number.POSITIVE_INFINITY;
  return Math.max(document.documentElement.clientWidth / width, 1);
}
