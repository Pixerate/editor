// Floating, dockable panels for any editor workspace: the reactive layout and its chrome.
export { default as PanelWorkspace } from './PanelWorkspace.svelte';
export type { PanelDescriptor } from './types.js';
export { default as FloatingPanel } from './FloatingPanel.svelte';
export { PanelLayoutState, createPanelLayoutState } from './panelLayoutState.svelte.js';
export { SpringPoint, type SpringPointMove } from './springPoint.svelte.js';
export { springCurve, springTransition, panelPresence, tabSwap, type PanelTransitionOptions } from './motion.js';
export * from '@pixerate/editor/panel-layout';
