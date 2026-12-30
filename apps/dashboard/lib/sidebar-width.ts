/** Kept in cookies, so that the server renders the sidebar the way it was left. */
export const WIDTH_COOKIE = "sidebar_width";
/** Written by the sidebar component itself. */
export const OPEN_COOKIE = "sidebar_state";

/** In pixels. */
export const MIN_WIDTH = 176;
export const MAX_WIDTH = 480;
export const DEFAULT_WIDTH = 256;
/** Dragged narrower than this, only the icons remain. */
const COLLAPSE_BELOW = 120;

export const clampWidth = (width: number) =>
  Math.round(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width)));

/** Reads the cookie, which can hold anything. */
export function parseWidth(value: string | undefined): number {
  const width = Number(value);
  return value && Number.isFinite(width) ? clampWidth(width) : DEFAULT_WIDTH;
}

/** The width for a pointer at this distance from the left edge, or null for only icons. */
export const widthAt = (x: number) => (x < COLLAPSE_BELOW ? null : clampWidth(x));

/** Never more than half of the window, which can be smaller than it was. */
export const cssWidth = (width: number) => `min(${width}px, 50vw)`;
