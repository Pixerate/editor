/**
 * Colour suggestions: WCAG 2 AA accessible foregrounds and OKLCH companion/palette suggestions.
 */

import { contrastLevel, contrastRatio } from './contrast.js';
import { oklabToOklch, oklabToRgb, oklchToOklab, rgbToOklab } from './convert.js';
import { formatHex } from './format.js';
import { deltaEOK, toSrgbGamut } from './gamut.js';
import { wheelToHue, hueToWheel, type ColorWheel } from './harmony.js';
import { nameColor } from './name.js';
import { parseColor } from './parse.js';
import type { Rgba } from './types.js';

/**
 * The foreground colour (as hex) closest in OKLCH lightness to `foreground` that meets WCAG 2 AA
 * against `background`, keeping hue and chroma. `large` uses the 3:1 large-text threshold.
 * `undefined` when no lightness passes (only possible for mid-grey backgrounds at extreme targets).
 */
export function suggestAccessibleForeground(foreground: Rgba, background: Rgba, options: { large?: boolean } = {}): string | undefined {
	const large = options.large ?? false;
	const lch = oklabToOklch(rgbToOklab(foreground));
	// Judge the colour as returned: rounding to 8-bit hex can move a ratio by a few hundredths,
	// enough to drop a candidate that only just passed back below the threshold.
	const asHex = (l: number): Rgba => parseColor(formatHex(toSrgbGamut(oklabToRgb(oklchToOklab({ ...lch, l })))))!;
	for (let d = 0.01; d <= 1; d += 0.01) {
		const downCand = asHex(Math.max(0, lch.l - d));
		const upCand = asHex(Math.min(1, lch.l + d));
		const downRatio = contrastRatio(downCand, background);
		const upRatio = contrastRatio(upCand, background);
		const downPass = contrastLevel(downRatio, { large }) !== 'fail';
		const upPass = contrastLevel(upRatio, { large }) !== 'fail';
		if (downPass && upPass) return formatHex(downRatio >= upRatio ? downCand : upCand);
		if (downPass) return formatHex(downCand);
		if (upPass) return formatHex(upCand);
	}
	return undefined;
}

export type ColorSuggestionRole =
	| 'tint'
	| 'warm'
	| 'analogous'
	| 'complement'
	| 'shade'
	| 'triad-a'
	| 'triad-b'
	| 'split-complement';

export interface ColorSuggestion {
	/** Gamut-mapped sRGB hex (`#rrggbb`). */
	hex: string;
	/** Perceptual colour name from `nameColor`. */
	name: string;
	/** Harmonic / tonal role relative to the base colour. */
	role: ColorSuggestionRole;
	/** Human-readable relationship label. */
	label: string;
}

export interface ColorPaletteSuggestion {
	id: string;
	name: string;
	colors: string[];
}

export interface SuggestColorsOptions {
	/** Maximum companion swatches to return (1..8, default `4`). */
	count?: number;
	/** Maximum multi-colour palette ribbons to return (0..4, default `2`). */
	paletteCount?: number;
	/** Wheel used to offset hues (`'rgb'` default for perceptual OKLCH rotations, or painter's `'ryb'`). */
	wheel?: ColorWheel;
}

export interface ColorSuggestionsResult {
	baseHex: string;
	baseName: string;
	swatches: ColorSuggestion[];
	palettes: ColorPaletteSuggestion[];
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const mod360 = (v: number): number => ((v % 360) + 360) % 360;

/**
 * Generates gamut-safe, perceptually balanced companion swatches and multi-colour sequences in OKLCH
 * around `input`. Works cleanly for vivid, dark, pastel, and achromatic colours alike.
 */
export function suggestColors(input: unknown, options: SuggestColorsOptions = {}): ColorSuggestionsResult | null {
	const parsed = parseColor(input);
	if (!parsed) return null;

	const count = Math.max(1, Math.min(8, Math.floor(options.count ?? 4)));
	const paletteCount = Math.max(0, Math.min(4, Math.floor(options.paletteCount ?? 2)));
	const wheel: ColorWheel = options.wheel === 'ryb' ? 'ryb' : 'rgb';

	const baseRgb = toSrgbGamut({ ...parsed, a: 1 });
	const baseHex = formatHex(baseRgb);
	const baseName = nameColor(baseHex)?.name ?? baseHex;
	const lch = oklabToOklch(rgbToOklab(baseRgb));

	// Near-achromatic colours have unreliable hue; seed a subtle studio indigo-blue anchor so
	// companion chips stay chromatic rather than collapsing onto duplicate greys.
	const seedHue = lch.c < 0.02 ? 255 : lch.h;
	const baseAngle = hueToWheel(seedHue, wheel);
	const safeC = Math.max(0.08, lch.c);

	const makeHex = (dl: number, cScale: number, dAngle: number): string => {
		const targetHue = wheelToHue(mod360(baseAngle + dAngle), wheel);
		const targetL = clamp(lch.l + dl, 0.16, 0.94);
		const targetC = clamp(safeC * cScale, 0.02, 0.30);
		return formatHex(toSrgbGamut(oklabToRgb(oklchToOklab({ l: targetL, c: targetC, h: targetHue, alpha: 1 }))));
	};

	const specs: Array<{ role: ColorSuggestionRole; label: string; hex: string }> = [
		{ role: 'tint', label: 'Luminous Tint', hex: makeHex(lch.l > 0.72 ? -0.22 : 0.24, 0.72, -10) },
		{ role: 'warm', label: 'Warm Companion', hex: makeHex(0.06, 1.04, -42) },
		{ role: 'analogous', label: 'Analogous Shift', hex: makeHex(0.03, 1.0, 34) },
		{ role: 'complement', label: 'Complement', hex: makeHex(-0.02, 0.96, 174) },
		{ role: 'shade', label: 'Deep Shade', hex: makeHex(lch.l < 0.34 ? 0.20 : -0.24, 0.85, 14) },
		{ role: 'triad-a', label: 'Triadic Lift', hex: makeHex(0.04, 0.92, 120) },
		{ role: 'triad-b', label: 'Triadic Counter', hex: makeHex(0.02, 0.92, -120) },
		{ role: 'split-complement', label: 'Split Complement', hex: makeHex(0.05, 0.94, 150) }
	];

	const swatches: ColorSuggestion[] = [];
	const acceptedRgba: Rgba[] = [baseRgb];
	for (const spec of specs) {
		if (swatches.length >= count) break;
		const candRgba = parseColor(spec.hex);
		if (!candRgba) continue;
		const tooClose = acceptedRgba.some((prev) => deltaEOK(prev, candRgba) < 0.04);
		if (tooClose) continue;
		acceptedRgba.push(candRgba);
		swatches.push({
			hex: spec.hex,
			name: nameColor(spec.hex)?.name ?? spec.hex,
			role: spec.role,
			label: spec.label
		});
	}

	// If extreme lightness left fewer distinct candidates than requested, backfill with step-separated tones.
	for (const fallbackL of [0.86, 0.64, 0.42, 0.22]) {
		if (swatches.length >= count) break;
		const hex = formatHex(toSrgbGamut(oklabToRgb(oklchToOklab({ l: fallbackL, c: clamp(safeC, 0.08, 0.22), h: seedHue, alpha: 1 }))));
		if (swatches.some((s) => s.hex === hex) || hex === baseHex) continue;
		swatches.push({
			hex,
			name: nameColor(hex)?.name ?? hex,
			role: fallbackL > lch.l ? 'tint' : 'shade',
			label: fallbackL > lch.l ? 'Luminous Tint' : 'Deep Shade'
		});
	}

	const tintHex = makeHex(lch.l > 0.72 ? -0.20 : 0.22, 0.74, 18);
	const deepAnalogHex = makeHex(lch.l < 0.30 ? 0.16 : -0.14, 0.95, -36);
	const midBridgeHex = makeHex(0.10, 0.80, 82);
	const compHex = makeHex(-0.02, 0.96, 174);

	const allPalettes: ColorPaletteSuggestion[] = [
		{ id: 'analogous-melt', name: 'Analogous Melt', colors: [deepAnalogHex, baseHex, tintHex] },
		{ id: 'complement-glow', name: 'Complement Glow', colors: [baseHex, midBridgeHex, compHex] },
		{ id: 'tonal-ladder', name: 'Tonal Ladder', colors: [makeHex(-0.22, 0.85, 8), baseHex, makeHex(0.24, 0.68, -8)] },
		{ id: 'warm-triad', name: 'Warm Triad', colors: [makeHex(0.05, 1.0, -42), baseHex, makeHex(0.04, 0.94, 118)] }
	];

	return {
		baseHex,
		baseName,
		swatches,
		palettes: allPalettes.slice(0, paletteCount)
	};
}
