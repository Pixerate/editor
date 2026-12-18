import type { ComponentProps } from 'svelte';
import type GradientEditorComponent from './GradientEditor.svelte';
import type FillPickerComponent from './FillPicker.svelte';
import type GradientStopBarComponent from './GradientStopBar.svelte';
import type LuminousFillEditorComponent from './LuminousFillEditor.svelte';

export { default as GradientEditor } from './GradientEditor.svelte';
export { default as FillPicker } from './FillPicker.svelte';
export { default as GradientStopBar } from './GradientStopBar.svelte';
export { default as LuminousFillEditor } from './LuminousFillEditor.svelte';
export type { FillMode } from './types.js';

export type GradientEditorProps = ComponentProps<typeof GradientEditorComponent>;
export type FillPickerProps = ComponentProps<typeof FillPickerComponent>;
export type GradientStopBarProps = ComponentProps<typeof GradientStopBarComponent>;
export type LuminousFillEditorProps = ComponentProps<typeof LuminousFillEditorComponent>;

export {
	createGradientController,
	type SvelteGradient
} from './gradientController.svelte.js';

// Re-export core gradient module for consumer convenience
export * from '@pixerate/editor/gradient';
