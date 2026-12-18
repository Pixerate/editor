/**
 * Perceptual OKLab colour naming against studio artist and standard CSS dictionaries.
 */

import { oklabToOklch, rgbToOklab } from './convert.js';
import { formatHex } from './format.js';
import { deltaEOK, toSrgbGamut } from './gamut.js';
import { NAMED_COLORS } from './named.js';
import { parseColor } from './parse.js';
import type { Oklab } from './types.js';

export type ColorNameDictionary = 'studio' | 'css';

export interface NameColorOptions {
	/** Dictionary to match against (`studio` curated pigment/design palette, or CSS named colours). Default `'studio'`. */
	dictionary?: ColorNameDictionary;
	/** Whether to prepend lightness/chroma qualifiers (Pale, Light, Deep, Dark, Muted, Vivid) when distance exceeds 0.065 ΔE OK. Default `true`. */
	qualifiers?: boolean;
}

export interface NamedColorResult {
	/** Human-readable name (including optional lightness/chroma qualifier). */
	name: string;
	/** Closest dictionary anchor name without added qualifier. */
	baseName: string;
	/** Normalised sRGB hex of the input colour. */
	hex: string;
	/** Normalised sRGB hex of the matched dictionary entry. */
	matchedHex: string;
	/** Perceptual distance in OKLab (ΔE OK) between the input and the matched anchor. */
	deltaE: number;
	/** Dictionary used for matching. */
	dictionary: ColorNameDictionary;
}

/** Curated studio and pigment anchor colours spanning OKLCH hue, lightness and chroma. */
export const STUDIO_COLOR_NAMES: ReadonlyArray<readonly [name: string, hex: string]> = [
	// Neutrals & earths
	['Obsidian', '#09090b'],
	['Charcoal', '#27272a'],
	['Graphite', '#3f3f46'],
	['Slate', '#64748b'],
	['Pewter', '#94a3b8'],
	['Silver', '#cbd5e1'],
	['Ash', '#d4d4d8'],
	['Warm Grey', '#a8a29e'],
	['Cream', '#f5f3ee'],
	['Ivory', '#fffff0'],
	['Snow', '#ffffff'],
	// Reds, oranges & earth pigments
	['Alizarin', '#be123c'],
	['Crimson', '#dc2626'],
	['Scarlet', '#ef4444'],
	['Vermilion', '#ea580c'],
	['Tangerine', '#f97316'],
	['Terracotta', '#e07a5f'],
	['Coral', '#fb7185'],
	['Salmon', '#fca5a5'],
	['Peach', '#fdba74'],
	['Rust', '#b45309'],
	['Burnt Sienna', '#9a3412'],
	['Raw Umber', '#78350f'],
	['Mahogany', '#7f1d1d'],
	['Chestnut', '#92400e'],
	['Sand', '#e7d7c1'],
	['Taupe', '#a89984'],
	// Yellows & greens
	['Ochre', '#ca8a04'],
	['Amber', '#f59e0b'],
	['Marigold', '#fbbf24'],
	['Gold', '#eab308'],
	['Cadmium Yellow', '#facc15'],
	['Lemon', '#fef08a'],
	['Chartreuse', '#a3e635'],
	['Lime', '#84cc16'],
	['Olive', '#65a30d'],
	['Moss', '#4d7c0f'],
	['Sage', '#84a98c'],
	['Emerald', '#10b981'],
	['Viridian', '#15803d'],
	['Forest', '#166534'],
	['Pine', '#14532d'],
	['Mint', '#6ee7b7'],
	['Seafoam', '#99f6e4'],
	// Cyans & blues
	['Teal', '#0d9488'],
	['Turquoise', '#14b8a6'],
	['Cyan', '#06b6d4'],
	['Sky', '#38bdf8'],
	['Cerulean', '#0284c7'],
	['Azure', '#0ea5e9'],
	['Cobalt', '#2563eb'],
	['Ultramarine', '#1d4ed8'],
	['Cornflower', '#60a5fa'],
	['Steel Blue', '#475569'],
	['Periwinkle', '#818cf8'],
	['Indigo', '#312e81'],
	['Navy', '#1e3a8a'],
	['Midnight', '#0f172a'],
	// Violets & magentas
	['Lavender', '#c4b5fd'],
	['Lilac', '#d8b4fe'],
	['Violet', '#7c3aed'],
	['Royal Violet', '#6a0dad'],
	['Amethyst', '#9333ea'],
	['Plum', '#581c87'],
	['Orchid', '#a855f7'],
	['Magenta', '#e12afb'],
	['Fuchsia', '#d946ef'],
	['Rose', '#f43f5e'],
	['Blush', '#fbcfe8'],
	['Berry', '#9d174d'],
	['Burgundy', '#881337'],
	['Wine', '#4c0519']
];

interface CompiledEntry {
	name: string;
	hex: string;
	lab: Oklab;
}

// No word boundary: CSS names run qualifiers into the base (`darkblue`, `lightgreen`, `mediumpurple`).
const QUALIFIER_PREFIX_RE = /^(?:pale|light|dark|deep|muted|soft|vivid|medium)/i;

let cachedStudio: CompiledEntry[] | null = null;
let cachedCss: CompiledEntry[] | null = null;

function compileEntries(pairs: ReadonlyArray<readonly [string, string]>): CompiledEntry[] {
	const out: CompiledEntry[] = [];
	for (const [name, hex] of pairs) {
		const parsed = parseColor(hex);
		if (!parsed) continue;
		out.push({ name, hex: formatHex(parsed), lab: rgbToOklab(parsed) });
	}
	return out;
}

function getEntries(dictionary: ColorNameDictionary): CompiledEntry[] {
	if (dictionary === 'css') {
		if (!cachedCss) {
			const pairs: Array<[string, string]> = [];
			for (const [name, hex] of Object.entries(NAMED_COLORS)) {
				if (name === 'transparent' || name.includes('grey')) continue;
				pairs.push([name, hex]);
			}
			cachedCss = compileEntries(pairs);
		}
		return cachedCss;
	}
	if (!cachedStudio) {
		cachedStudio = compileEntries(STUDIO_COLOR_NAMES);
	}
	return cachedStudio;
}

/**
 * Finds the perceptually closest human-readable colour name in OKLab space.
 * Returns `null` if the input cannot be parsed as a colour.
 */
export function nameColor(input: unknown, options: NameColorOptions = {}): NamedColorResult | null {
	const parsed = parseColor(input);
	if (!parsed) return null;

	const dictionary: ColorNameDictionary = options.dictionary === 'css' ? 'css' : 'studio';
	const qualifiers = options.qualifiers ?? true;

	const mapped = toSrgbGamut({ ...parsed, a: 1 });
	const hex = formatHex(mapped);
	const lab = rgbToOklab(mapped);
	const lch = oklabToOklch(lab);
	const entries = getEntries(dictionary);

	let best = entries[0];
	let bestWeighted = Infinity;
	for (const entry of entries) {
		const d = Math.hypot(lab.l - entry.lab.l, (lab.a - entry.lab.a) * 1.15, (lab.b - entry.lab.b) * 1.15);
		if (d < bestWeighted) {
			bestWeighted = d;
			best = entry;
		}
	}

	const matchedRgba = parseColor(best.hex)!;
	const exactDeltaE = Math.round(deltaEOK(mapped, matchedRgba) * 10000) / 10000;

	let name = best.name;
	if (
		qualifiers &&
		lch.c >= 0.025 &&
		exactDeltaE >= 0.065 &&
		!QUALIFIER_PREFIX_RE.test(best.name)
	) {
		if (lch.l > 0.85) name = `Pale ${best.name}`;
		else if (lch.l > 0.74) name = `Light ${best.name}`;
		else if (lch.l < 0.25) name = `Dark ${best.name}`;
		else if (lch.l < 0.36) name = `Deep ${best.name}`;
		else if (lch.c < 0.075) name = `Muted ${best.name}`;
		else if (lch.c > 0.22 && lch.l > 0.42 && lch.l < 0.78) name = `Vivid ${best.name}`;
	}

	return {
		name,
		baseName: best.name,
		hex,
		matchedHex: best.hex,
		deltaE: exactDeltaE,
		dictionary
	};
}
