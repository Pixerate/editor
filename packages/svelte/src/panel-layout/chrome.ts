import { getContext, setContext, type Component, type Snippet } from 'svelte';

/**
 * Classes for the look of a floating panel's parts. Each replaces the default look of its part
 * (layout and size stay the component's), so a host can give panels its own surfaces and
 * buttons. Leave one out to keep its default.
 */
export interface PanelChromeClasses {
	/** The panel card: background, border, shadow, blur. */
	surface?: string;
	/** A tucked panel's handle on the workspace edge. */
	handle?: string;
	/** The title bar's tuck, fold and close buttons. */
	control?: string;
	/** The drag grip's mark. */
	grip?: string;
	/** A tab that isn't selected. */
	tab?: string;
	/** The selected tab. */
	tabActive?: string;
	/** A folded group's rows, one per tab. */
	foldedRow?: string;
	/** The "Combine as tab" badge and snap guides' colour. */
	badge?: string;
}

/** What a host's tooltip receives: render the trigger with `children`, spreading its props. */
export interface PanelTooltipProps {
	content: string;
	side?: 'top' | 'bottom' | 'left' | 'right';
	children: Snippet<[Record<string, unknown>]>;
}

/** How panels look in a host: its classes and its tooltip. */
export interface PanelChrome {
	classes?: PanelChromeClasses;
	/** Wraps each control. Without one, controls get a `title`. */
	Tooltip?: Component<PanelTooltipProps>;
}

export const DEFAULT_PANEL_CLASSES: Required<PanelChromeClasses> = {
	surface: 'border border-border bg-background/95 text-foreground shadow-xl backdrop-blur',
	handle: 'border border-border bg-background/95 text-foreground shadow-lg backdrop-blur hover:bg-muted',
	control:
		'rounded-full bg-foreground/5 text-foreground hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
	grip: 'bg-muted-foreground/50',
	tab: 'border-transparent bg-foreground/5 font-medium text-muted-foreground hover:text-foreground',
	tabActive: 'border-primary/50 bg-primary/15 font-semibold text-foreground',
	foldedRow: 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
	badge: 'border border-border bg-background/95 text-foreground shadow-lg backdrop-blur'
};

const KEY = Symbol('pixerate-panel-chrome');

/** Makes the floating panels inside this component use the host's classes and tooltip. */
export function setPanelChrome(chrome: PanelChrome): void {
	setContext(KEY, chrome);
}

/** The chrome set above this component, or none. */
export function getPanelChrome(): PanelChrome {
	return getContext<PanelChrome | undefined>(KEY) ?? {};
}

/** The class for `part`: the host's, else the default. */
export function panelClass(chrome: PanelChrome, part: keyof PanelChromeClasses): string {
	return chrome.classes?.[part] ?? DEFAULT_PANEL_CLASSES[part];
}

/**
 * Props for a control that a tooltip wraps: the tooltip's trigger props, with event handlers
 * run before the control's own, so both work.
 */
export function withTip(tip: Record<string, unknown>, own: Record<string, unknown>): Record<string, unknown> {
	const out: Record<string, unknown> = { ...tip, ...own };
	for (const [key, handler] of Object.entries(own)) {
		const theirs = tip[key];
		if (key.startsWith('on') && typeof handler === 'function' && typeof theirs === 'function') {
			out[key] = (event: Event) => {
				(theirs as (e: Event) => void)(event);
				(handler as (e: Event) => void)(event);
			};
		}
	}
	return out;
}
