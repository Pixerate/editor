/**
 * Keystroke overlays (#561): the shortcuts a presenter presses in a screen recording, shown as
 * small titles ("⌘⇧P") while they happen. The overlays are ordinary title clips on a keystroke
 * track (a video track with a `keystrokes` style), so they draw, export and edit like any title;
 * each carries the combo it shows in `keystroke`, which is how regenerating finds and replaces
 * them without touching the user's other clips.
 *
 * `planVideoKeystrokeOverlays` is a pure function of the clip's key events (mapped onto the
 * timeline through its in point, speed or ramp by `videoClipInputEvents`) and the style: it groups
 * modifiers into combos, hides plain typing unless `showLetters`, drops hidden combos and merges
 * quick repeats into one overlay with a count.
 */
import type { VideoEdit } from './edit.js';
import { videoClipInputEvents } from './events.js';
import { allVideoClipIds, findVideoClip, videoClipEnd } from './timeline.js';
import { VIDEO_TEXT_ANCHORS, type VideoAsset, type VideoKeyEvent, type VideoKeyModifier, type VideoKeystrokeStyle, type VideoMediaClip, type VideoProject, type VideoTextAnchor, type VideoTextClip, type VideoTrack } from './types.js';

export const VIDEO_KEYSTROKE_DEFAULTS = {
	fontSize: 44,
	anchor: 'bottom' as VideoTextAnchor,
	margin: 64,
	fadeIn: 120,
	fadeOut: 200,
	color: '#ffffff',
	background: 'rgba(15,23,42,0.85)',
	fontFamily: 'system-ui, sans-serif',
	showLetters: false,
	hidden: [] as string[],
	mergeMs: 700,
	holdMs: 1200
};
export const VIDEO_KEYSTROKE_LIMITS = {
	fontSize: { min: 8, max: 400 },
	margin: { min: 0, max: 2000 },
	fadeIn: { min: 0, max: 2000 },
	fadeOut: { min: 0, max: 2000 },
	mergeMs: { min: 0, max: 10000 },
	holdMs: { min: 100, max: 20000 }
} as const;
export const VIDEO_TEXT_ANCHOR_LABELS: Record<VideoTextAnchor, string> = {
	center: 'Centre',
	top: 'Top',
	bottom: 'Bottom',
	left: 'Left',
	right: 'Right',
	'top-left': 'Top left',
	'top-right': 'Top right',
	'bottom-left': 'Bottom left',
	'bottom-right': 'Bottom right'
};
const STYLE_KEYS = ['fontSize', 'anchor', 'margin', 'fadeIn', 'fadeOut', 'color', 'background', 'fontFamily', 'showLetters', 'hidden', 'mergeMs', 'holdMs'];
/** The style fields that change which overlays there are (the rest only change how they look). */
export const VIDEO_KEYSTROKE_FILTER_FIELDS = ['showLetters', 'hidden', 'mergeMs', 'holdMs'] as const;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
const within = (v: unknown, path: string, { min, max }: { min: number; max: number }): number | undefined => {
	if (v === undefined) return undefined;
	if (typeof v !== 'number' || !Number.isFinite(v)) return bad(path, 'must be a number');
	if (v < min || v > max) bad(path, `must be between ${min} and ${max}`);
	return v;
};
const text = (v: unknown, path: string, what: string): string | undefined => {
	if (v === undefined) return undefined;
	if (typeof v !== 'string' || !v.trim()) return bad(path, `must be ${what}`);
	return v;
};
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

// ---------------------------------------------------------------------------------------------
// Combos
// ---------------------------------------------------------------------------------------------

/** Keys that are only modifiers: pressing one alone is not a shortcut. */
const MODIFIER_KEYS = new Set(['shift', 'control', 'ctrl', 'alt', 'altgraph', 'meta', 'os', 'capslock', 'fn', 'super', 'hyper']);
const MOD_ALIASES: Record<string, VideoKeyModifier> = { shift: 'shift', '⇧': 'shift', ctrl: 'ctrl', control: 'ctrl', ctl: 'ctrl', '⌃': 'ctrl', alt: 'alt', option: 'alt', opt: 'alt', '⌥': 'alt', meta: 'meta', cmd: 'meta', command: 'meta', super: 'meta', win: 'meta', '⌘': 'meta' };
const KEY_ALIASES: Record<string, string> = {
	esc: 'escape',
	'⎋': 'escape',
	return: 'enter',
	'↵': 'enter',
	'⏎': 'enter',
	del: 'delete',
	'⌦': 'delete',
	'⌫': 'backspace',
	'⇥': 'tab',
	left: 'arrowleft',
	right: 'arrowright',
	up: 'arrowup',
	down: 'arrowdown',
	'←': 'arrowleft',
	'→': 'arrowright',
	'↑': 'arrowup',
	'↓': 'arrowdown',
	' ': 'space',
	spacebar: 'space',
	'␣': 'space'
};
/** Apple's order for modifier symbols: ⌃ ⌥ ⇧ ⌘. */
const SYMBOL_ORDER: VideoKeyModifier[] = ['ctrl', 'alt', 'shift', 'meta'];
const MOD_SYMBOLS: Record<VideoKeyModifier, string> = { ctrl: '⌃', alt: '⌥', shift: '⇧', meta: '⌘' };
const MOD_WORDS: Record<VideoKeyModifier, string> = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift', meta: 'Cmd' };
const KEY_SYMBOLS: Record<string, string> = { enter: '↵', escape: 'Esc', tab: '⇥', backspace: '⌫', delete: '⌦', arrowleft: '←', arrowright: '→', arrowup: '↑', arrowdown: '↓', space: 'Space', pageup: 'PgUp', pagedown: 'PgDn' };
const KEY_WORDS: Record<string, string> = { enter: 'Enter', escape: 'Esc', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', arrowleft: 'Left', arrowright: 'Right', arrowup: 'Up', arrowdown: 'Down', space: 'Space', pageup: 'PgUp', pagedown: 'PgDn' };

/** A key name in its canonical form: lower case, `" "` as `space`, aliases (`Esc`, `Return`, `←`) resolved. */
export function normalizeVideoKeyName(key: string): string {
	const k = key.length === 1 ? key.toLowerCase() : key.trim().toLowerCase();
	return KEY_ALIASES[k] ?? k;
}

/** A key press as a canonical combo id, modifiers first in a fixed order: `"ctrl+shift+meta+p"`, `"enter"`. */
export function videoKeyComboId(e: Pick<VideoKeyEvent, 'key' | 'mods'>): string {
	const mods = new Set(e.mods ?? []);
	return [...SYMBOL_ORDER.filter((m) => mods.has(m)), normalizeVideoKeyName(e.key)].join('+');
}

/**
 * Reads a combo as people write it, `"Meta+Shift+P"`, `"cmd+shift+p"`, `"Ctrl-Alt-Del"` or
 * `"⌘⇧P"`, to its canonical id (`"shift+meta+p"`). Throws with a useful message when it names no key.
 */
export function parseVideoKeyCombo(combo: string): string {
	const s = combo.trim();
	if (!s) throw new Error('A key combo cannot be empty; write it like "Meta+Shift+P", "cmd+shift+p" or "⌘⇧P".');
	const mods = new Set<VideoKeyModifier>();
	let rest = s;
	// Leading modifier symbols, as in "⌘⇧P".
	while (rest.length > 1 && '⇧⌃⌥⌘'.includes(rest[0])) {
		mods.add(MOD_ALIASES[rest[0]]);
		rest = rest.slice(1);
	}
	// "+"- or "-"-separated words; a trailing "+" or "-" is the key itself ("Ctrl++").
	const parts = rest.length > 1 ? rest.split(/(?<=.)[+-](?=.)/) : [rest];
	const key = parts.pop()!;
	for (const p of parts) {
		const m = MOD_ALIASES[p.trim().toLowerCase()];
		if (!m) throw new Error(`"${p}" in "${combo}" is not a modifier; use shift, ctrl, alt (option) or meta (cmd), or ⇧ ⌃ ⌥ ⌘.`);
		mods.add(m);
	}
	const lower = key.trim().toLowerCase();
	if (MOD_ALIASES[lower] && parts.length === 0 && mods.size === 0 && lower.length > 1) throw new Error(`"${combo}" is only a modifier; name the key it goes with, like "${key}+P".`);
	return [...SYMBOL_ORDER.filter((m) => mods.has(m)), normalizeVideoKeyName(key === ' ' ? ' ' : key.trim())].join('+');
}

/** How a combo id reads in an overlay: symbols (`"⌘⇧P"`, the default) or words (`"Cmd+Shift+P"`). */
export function formatVideoKeyCombo(id: string, labels: 'symbols' | 'words' = 'symbols'): string {
	const parts = id.split(/\+(?=.)/);
	const key = parts.pop()!;
	const mods = parts as VideoKeyModifier[];
	const k = (labels === 'symbols' ? KEY_SYMBOLS : KEY_WORDS)[key] ?? (key.length === 1 ? key.toUpperCase() : /^f\d{1,2}$/.test(key) ? key.toUpperCase() : key.charAt(0).toUpperCase() + key.slice(1));
	if (labels === 'symbols') return `${mods.map((m) => MOD_SYMBOLS[m]).join('')}${k}`;
	return [...mods.map((m) => MOD_WORDS[m]), k].join('+');
}

/** Whether a press is part of typing (a character, space or backspace, at most with shift), hidden unless `showLetters`. */
export function isVideoTypingKey(e: Pick<VideoKeyEvent, 'key' | 'mods'>): boolean {
	const mods = (e.mods ?? []).filter((m) => m !== 'shift');
	if (mods.length) return false;
	const k = normalizeVideoKeyName(e.key);
	return [...e.key].length === 1 || k === 'space' || k === 'backspace' || k === 'delete';
}

/** Whether a press is a modifier on its own (Shift, Meta...), never shown. */
export const isVideoModifierKey = (e: Pick<VideoKeyEvent, 'key'>): boolean => MODIFIER_KEYS.has(e.key.toLowerCase());

// ---------------------------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------------------------

/** A keystroke style from JSON, checked field by field (`path` names the first bad one). `undefined` when there is none. */
export function parseVideoKeystrokeStyle(v: unknown, path = 'keystrokes'): VideoKeystrokeStyle | undefined {
	if (v === undefined) return undefined;
	if (!isObj(v)) return bad(path, `must be an object { ${STYLE_KEYS.join(', ')} }`);
	const unknown = Object.keys(v).find((k) => !STYLE_KEYS.includes(k));
	if (unknown) bad(`${path}.${unknown}`, `is not a keystroke style field; use ${STYLE_KEYS.join(', ')}`);
	const L = VIDEO_KEYSTROKE_LIMITS;
	if (v.anchor !== undefined && !VIDEO_TEXT_ANCHORS.includes(v.anchor as VideoTextAnchor)) bad(`${path}.anchor`, `must be one of ${VIDEO_TEXT_ANCHORS.map((a) => `"${a}"`).join(', ')}`);
	if (v.showLetters !== undefined && typeof v.showLetters !== 'boolean') bad(`${path}.showLetters`, 'must be true or false');
	let hidden: string[] | undefined;
	if (v.hidden !== undefined) {
		if (!Array.isArray(v.hidden)) bad(`${path}.hidden`, 'must be a list of combos such as ["Meta+V", "⌘⇧P"]');
		if ((v.hidden as unknown[]).length > 200) bad(`${path}.hidden`, 'holds more than 200 combos');
		hidden = (v.hidden as unknown[]).map((h, i) => {
			if (typeof h !== 'string') return bad(`${path}.hidden[${i}]`, 'must be a combo such as "Meta+V"');
			try {
				parseVideoKeyCombo(h);
			} catch (e) {
				bad(`${path}.hidden[${i}]`, `is not a key combo: ${(e as Error).message.replace(/\.$/, '')}`);
			}
			return h;
		});
	}
	return compact({
		fontSize: within(v.fontSize, `${path}.fontSize`, L.fontSize),
		anchor: v.anchor as VideoTextAnchor | undefined,
		margin: within(v.margin, `${path}.margin`, L.margin),
		fadeIn: within(v.fadeIn, `${path}.fadeIn`, L.fadeIn),
		fadeOut: within(v.fadeOut, `${path}.fadeOut`, L.fadeOut),
		color: text(v.color, `${path}.color`, 'a CSS colour'),
		background: text(v.background, `${path}.background`, 'a CSS colour'),
		fontFamily: text(v.fontFamily, `${path}.fontFamily`, 'a CSS font family'),
		showLetters: v.showLetters as boolean | undefined,
		hidden,
		mergeMs: within(v.mergeMs, `${path}.mergeMs`, L.mergeMs),
		holdMs: within(v.holdMs, `${path}.holdMs`, L.holdMs)
	});
}

/** A keystroke style with `patch` merged in: `null` removes a field (back to its default). Checked. */
export function mergeVideoKeystrokeStyle(current: VideoKeystrokeStyle | undefined, patch: Record<string, unknown>): VideoKeystrokeStyle {
	const next: Record<string, unknown> = { ...current };
	for (const [k, v] of Object.entries(patch)) {
		if (v === undefined) continue;
		if (v === null) delete next[k];
		else next[k] = v;
	}
	return parseVideoKeystrokeStyle(next, 'keystrokes') ?? {};
}

export type VideoResolvedKeystrokeStyle = typeof VIDEO_KEYSTROKE_DEFAULTS;

/** A keystroke style with every default filled in. */
export function resolveVideoKeystrokeStyle(style: VideoKeystrokeStyle | undefined): VideoResolvedKeystrokeStyle {
	return { ...VIDEO_KEYSTROKE_DEFAULTS, ...compact(style ?? {}), hidden: [...(style?.hidden ?? [])] };
}

/** The title fields an overlay gets from a style (its look; timing and fades come from the plan). */
export function videoKeystrokeTextFields(style: VideoKeystrokeStyle | undefined): Pick<VideoTextClip, 'fontSize' | 'color' | 'background' | 'fontFamily' | 'fontWeight' | 'anchor' | 'margin'> {
	const s = resolveVideoKeystrokeStyle(style);
	return { fontSize: s.fontSize, color: s.color, background: s.background, fontFamily: s.fontFamily, fontWeight: 600, anchor: s.anchor, margin: s.margin };
}

// ---------------------------------------------------------------------------------------------
// Planning
// ---------------------------------------------------------------------------------------------

/** One overlay: a combo shown from `start` to `end` (timeline ms). */
export interface VideoKeystrokeOverlay {
	/** What it shows: the combo, with "×3" when it was pressed three times in a row. */
	text: string;
	/** The combo as written in overlays (`"⌘⇧P"`) and its canonical id (`"shift+meta+p"`). */
	combo: string;
	id: string;
	count: number;
	start: number;
	end: number;
	/** Timeline ms of each press it shows. */
	presses: number[];
	/** Fades, ms: 0 where it hands straight over to the next overlay (or takes over from the one before). */
	fadeIn: number;
	fadeOut: number;
}

export interface VideoKeystrokePlan {
	clip: string;
	asset: string;
	style: VideoResolvedKeystrokeStyle;
	overlays: VideoKeystrokeOverlay[];
	/** Presses left out: plain typing (without showLetters), hidden combos and lone modifiers. */
	skipped: { typing: number; hidden: number; modifiers: number };
}

/** The clip and its asset, checked: a media clip playing a video or audio asset with key events. */
export function videoKeystrokeTarget(project: VideoProject, clipId: string): { clip: VideoMediaClip; asset: VideoAsset } {
	const found = findVideoClip(project, clipId);
	if (!found) throw new Error(`There is no clip "${clipId}" on the project's tracks; get_video_project lists the clips.`);
	const clip = found.clip;
	if (clip.type !== 'media') throw new Error(`Clip "${clipId}" is a ${clip.type} clip; keystroke overlays come from a media clip playing a screen recording with key events.`);
	const asset = project.assets.find((a) => a.id === clip.asset);
	if (!asset) throw new Error(`Clip "${clipId}" plays asset "${clip.asset}", which is not in the project.`);
	if (!asset.events?.keys?.length) throw new Error(`Clip "${clipId}" plays asset "${asset.id}", which has no key events; attach the recording's key presses with set_video_asset_events first.`);
	return { clip, asset };
}

/** Whether a clip plays an asset with key events, so it can have keystroke overlays (for showing a keystroke panel). */
export function videoClipHasKeyEvents(project: VideoProject, clipId: string | undefined): boolean {
	if (!clipId) return false;
	const clip = findVideoClip(project, clipId)?.clip;
	if (clip?.type !== 'media') return false;
	return !!project.assets.find((a) => a.id === clip.asset)?.events?.keys?.length;
}

/**
 * The overlays a clip's key presses make with `style`: combos with their modifiers, plain typing
 * left out unless `showLetters`, hidden combos dropped, presses of one combo closer than `mergeMs`
 * merged with a count. Each overlay lasts `holdMs` after its last press, ends where the next
 * starts (handing over without fades) and never runs past the clip.
 */
export function planVideoKeystrokeOverlays(project: VideoProject, clipId: string, style?: VideoKeystrokeStyle): VideoKeystrokePlan {
	const { clip, asset } = videoKeystrokeTarget(project, clipId);
	const s = resolveVideoKeystrokeStyle(style);
	const hidden = new Set(s.hidden.map(parseVideoKeyCombo));
	const skipped = { typing: 0, hidden: 0, modifiers: 0 };
	const groups: { id: string; presses: number[] }[] = [];
	for (const e of videoClipInputEvents(clip, asset, { kinds: ['key'] })) {
		if (e.kind !== 'key') continue;
		if (isVideoModifierKey(e)) {
			skipped.modifiers++;
			continue;
		}
		const id = videoKeyComboId(e);
		if (hidden.has(id)) {
			skipped.hidden++;
			continue;
		}
		if (!s.showLetters && isVideoTypingKey(e)) {
			skipped.typing++;
			continue;
		}
		const last = groups[groups.length - 1];
		if (last && last.id === id && e.time - last.presses[last.presses.length - 1] <= s.mergeMs) last.presses.push(e.time);
		else groups.push({ id, presses: [e.time] });
	}
	const end = videoClipEnd(clip);
	const overlays: VideoKeystrokeOverlay[] = [];
	groups.forEach((g, i) => {
		const start = g.presses[0];
		const held = Math.min(g.presses[g.presses.length - 1] + s.holdMs, end);
		const next = groups[i + 1]?.presses[0];
		const cut = next !== undefined && next < held;
		const stop = cut ? next : held;
		if (!(stop - start > 0.5)) return;
		const prev = overlays[overlays.length - 1];
		const handedOver = !!prev && Math.abs(prev.end - start) < 0.5;
		const combo = formatVideoKeyCombo(g.id);
		const length = stop - start;
		overlays.push({
			text: g.presses.length > 1 ? `${combo} ×${g.presses.length}` : combo,
			combo,
			id: g.id,
			count: g.presses.length,
			start,
			end: stop,
			presses: g.presses,
			fadeIn: handedOver ? 0 : Math.min(s.fadeIn, length / 2),
			fadeOut: cut ? 0 : Math.min(s.fadeOut, length / 2)
		});
	});
	return { clip: clip.id, asset: asset.id, style: s, overlays, skipped };
}

/** The project's keystroke track: the first track with a keystroke style, or `null`. */
export function videoKeystrokeTrack(project: Pick<VideoProject, 'tracks'>): VideoTrack | null {
	return project.tracks.find((t) => t.keystrokes) ?? null;
}

/** The generated overlays on a track (title clips with a `keystroke`). */
export const videoKeystrokeClips = (track: VideoTrack): VideoTextClip[] => track.clips.filter((c): c is VideoTextClip => c.type === 'text' && c.keystroke !== undefined);

export interface VideoKeystrokeEdits {
	/** Apply them together as one undo step (`controller.apply(edits)`). */
	edits: VideoEdit[];
	plan: VideoKeystrokePlan;
	/** The keystroke track (made by the edits when `newTrack`). */
	track: string;
	newTrack: boolean;
	/** The ids the new overlays get, in time order. */
	ids: string[];
	/** Earlier overlays of this clip that the edits remove. */
	removed: string[];
}

/**
 * The edits that (re)generate a clip's keystroke overlays: the keystroke track (made at the top
 * when there is none) with `style` merged into its own, the overlays generated earlier over this
 * clip's span removed, and one title clip per overlay added. Other clips are left alone; one that
 * is in the way makes the edit refuse.
 */
export function videoKeystrokeOverlayEdits(project: VideoProject, clipId: string, patch: Record<string, unknown> = {}): VideoKeystrokeEdits {
	const existing = videoKeystrokeTrack(project);
	const style = mergeVideoKeystrokeStyle(existing?.keystrokes, patch);
	const plan = planVideoKeystrokeOverlays(project, clipId, style);
	const source = findVideoClip(project, clipId)!.clip;
	const from = source.start;
	const to = videoClipEnd(source);
	const removed = existing ? videoKeystrokeClips(existing).filter((c) => c.start < to - 0.5 && videoClipEnd(c) > from + 0.5).map((c) => c.id) : [];
	const takenIds = allVideoClipIds(project).filter((id) => !removed.includes(id));
	const trackIds = project.tracks.map((t) => t.id);
	let trackId = existing?.id;
	if (!trackId) for (let n = 1; !trackId; n++) if (!trackIds.includes(n === 1 ? 'keys' : `keys${n}`)) trackId = n === 1 ? 'keys' : `keys${n}`;
	const edits: VideoEdit[] = [];
	if (existing) edits.push({ op: 'update_track', track: trackId, set: { keystrokes: style } });
	else edits.push({ op: 'add_track', track: { id: trackId, kind: 'video', name: 'Keystrokes', keystrokes: style }, at: 0 });
	if (removed.length) edits.push({ op: 'delete_clips', clips: removed });
	const ids: string[] = [];
	const taken = new Set(takenIds);
	const look = videoKeystrokeTextFields(style);
	for (const o of plan.overlays) {
		let n = 1;
		while (taken.has(`key${n}`)) n++;
		const id = `key${n}`;
		taken.add(id);
		ids.push(id);
		edits.push({
			op: 'add_clip',
			track: trackId,
			clip: { type: 'text', id, name: `Keys ${o.combo}`, text: o.text, keystroke: o.combo, start: o.start, duration: o.end - o.start, ...look, ...(o.fadeIn ? { fadeIn: o.fadeIn } : {}), ...(o.fadeOut ? { fadeOut: o.fadeOut } : {}) }
		});
	}
	return { edits, plan, track: trackId, newTrack: !existing, ids, removed };
}

/**
 * The edits that restyle the keystroke track: its style with `patch` merged in, and the look
 * (size, colours, font, anchor, margin) applied to every overlay on it. Fades and the filter
 * fields (showLetters, hidden, mergeMs, holdMs) are saved for the next generation.
 */
export function videoKeystrokeStyleEdits(project: VideoProject, patch: Record<string, unknown>, trackId?: string): { edits: VideoEdit[]; track: string; style: VideoKeystrokeStyle; restyled: string[] } {
	const track = trackId ? project.tracks.find((t) => t.id === trackId) : videoKeystrokeTrack(project);
	if (!track) {
		if (trackId) throw new Error(`There is no track "${trackId}"; the tracks are ${project.tracks.map((t) => `"${t.id}"`).join(', ') || 'none'}.`);
		throw new Error('There is no keystroke track yet; generate_video_keystroke_overlays makes one (it takes the same style fields).');
	}
	if (!track.keystrokes) throw new Error(`Track "${track.id}" is not a keystroke track; ${videoKeystrokeTrack(project) ? `the keystroke track is "${videoKeystrokeTrack(project)!.id}"` : 'generate_video_keystroke_overlays makes one'}.`);
	const style = mergeVideoKeystrokeStyle(track.keystrokes, patch);
	const look = videoKeystrokeTextFields(style);
	const clips = videoKeystrokeClips(track);
	const edits: VideoEdit[] = [{ op: 'update_track', track: track.id, set: { keystrokes: style } }];
	for (const c of clips) edits.push({ op: 'update_clip', clip: c.id, set: { ...look } });
	return { edits, track: track.id, style, restyled: clips.map((c) => c.id) };
}

