/**
 * A headless model for a workspace of floating panels: open, close and stack several panels;
 * float them, snap them to the workspace edges, insets and each other, glue them together,
 * group them as tabs, fold them to their title bar and tuck them to an edge as a handle. The
 * arrangement is kept through a storage adapter. Includes the spring and momentum maths a
 * renderer needs for interruptible motion. No DOM and no framework.
 */
export * from './types';
export * from './geometry';
export * from './spring';
export * from './storage';
export * from './store';
