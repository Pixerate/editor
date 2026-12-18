/**
 * Agent tools for colour inspection, contrast verification, palette checking, harmonies, and mixing.
 */

import type { AgentTool, AgentToolProvider } from '../tools/registry.js';
import type { JsonSchema } from '../tools/schema.js';
import { parseColor } from './parse.js';
import { formatColor, formatHex } from './format.js';
import { relativeLuminance, contrastRatio, contrastLevel } from './contrast.js';
import { checkPaletteColors } from './vision.js';
import { colorHarmony, HARMONY_KINDS, type ColorWheel, type HarmonyKind } from './harmony.js';
import { mixColors } from './mix.js';
import { rgbToHsl, rgbToOklab, oklabToOklch } from './convert.js';
import { inSrgbGamut, toSrgbGamut } from './gamut.js';
import { suggestAccessibleForeground, suggestColors } from './suggest.js';
import { nameColor, type ColorNameDictionary } from './name.js';
import { inkSide } from './ink.js';
import {
	parseDualColor,
	normalizeDualColor,
	formatDualColor,
	resolveColor,
	deriveDualColor,
	checkDualColorContrast,
	dualColorsToCss,
	DEFAULT_SCHEME_SURFACES,
	type DualColor,
	type ColorScheme
} from './dual.js';
import type { ColorFormat, ColorVision, Rgba } from './types.js';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const fail = (message: string): never => {
	throw new Error(message);
};

const COLOR_PARAM_DESC = 'Any CSS colour: hex, rgb(), hsl(), oklch(), oklab(), color(display-p3 …) or a name.';

const DUAL_COLOR_PARAM_DESC =
	'Any CSS colour, light-dark(#light, #dark) string, or { light, dark } object.';

const DUAL_COLOR_SCHEMA: JsonSchema = {
	oneOf: [
		{ type: 'string', description: 'Plain CSS colour or light-dark() syntax.' },
		{
			type: 'object',
			properties: {
				light: { type: 'string', description: 'CSS colour for light scheme.' },
				dark: { type: 'string', description: 'CSS colour for dark scheme.' }
			},
			required: ['light', 'dark'],
			additionalProperties: false
		}
	],
	description: DUAL_COLOR_PARAM_DESC
};

function requireColor(input: unknown, name: string): Rgba {
	if (typeof input === 'string' && input.trim().toLowerCase().startsWith('light-dark(')) {
		fail('This is a dual colour (light-dark); use check_dual_color_contrast, or pass one half.');
	}
	if (typeof input !== 'string' || !input.trim()) {
		fail(`"${String(input)}" is not a colour I can read; use hex (#2a4b8d), rgb(), hsl(), oklch() or a CSS colour name.`);
	}
	const parsed = parseColor(input);
	if (!parsed) {
		fail(`"${input}" is not a colour I can read; use hex (#2a4b8d), rgb(), hsl(), oklch() or a CSS colour name.`);
	}
	return parsed!;
}

function requireDualColor(input: unknown, name: string): DualColor {
	const parsed = normalizeDualColor(input);
	if (!parsed) {
		fail(`"${String(input)}" is not a dual colour I can read; use a CSS colour, light-dark(), or { light, dark }.`);
	}
	return parsed!;
}

const findAccessibleLightness = (fg: Rgba, bg: Rgba, large: boolean): string | undefined => suggestAccessibleForeground(fg, bg, { large });

export interface ColorToolProviderOptions {
	/** Provider id (unique per registry). Default 'color'. */
	id?: string;
	/** Tool-name prefix; defaults to provider id, '' for bare names. */
	namespace?: string;
}

/**
 * Creates an AgentToolProvider with colour inspection, contrast checks, palette checks,
 * harmony suggestions, and colour mixing.
 */
export function createColorToolProvider(options: ColorToolProviderOptions = {}): AgentToolProvider {
	const id = options.id ?? 'color';
	const namespace = options.namespace ?? 'color';

	const inspectColor: AgentTool = {
		name: 'inspect_color',
		title: 'Inspect colour',
		description:
			'Inspects a colour string across multiple colour spaces and formats, reporting hex, sRGB channels, HSL, OKLCH, wide-gamut status, gamut-mapped fallback, and relative luminance.',
		inputSchema: {
			type: 'object',
			properties: {
				color: { type: 'string', description: COLOR_PARAM_DESC }
			},
			required: ['color'],
			additionalProperties: false
		},
		annotations: { title: 'Inspect colour', ...READ },
		handler: (args: Record<string, any>) => {
			const { color } = args;
			const rgba = requireColor(color, 'color');
			const inGamut = inSrgbGamut(rgba);
			const mappedRgba = inGamut ? rgba : toSrgbGamut(rgba);
			const hsl = rgbToHsl(mappedRgba);
			const oklab = rgbToOklab(rgba);
			const oklch = oklabToOklch(oklab);

			const formats: ColorFormat[] = ['hex', 'rgb', 'hsl', 'oklab', 'oklch'];
			const css: Record<string, string> = {};
			for (const f of formats) {
				css[f] = formatColor(rgba, f);
			}

			return {
				hex: formatHex(mappedRgba),
				alpha: Math.round(rgba.a * 1000) / 1000,
				rgb: {
					r: Math.round(Math.min(1, Math.max(0, mappedRgba.r)) * 255),
					g: Math.round(Math.min(1, Math.max(0, mappedRgba.g)) * 255),
					b: Math.round(Math.min(1, Math.max(0, mappedRgba.b)) * 255)
				},
				hsl: {
					h: Math.round(hsl.h * 10) / 10,
					s: Math.round(hsl.s * 1000) / 1000,
					l: Math.round(hsl.l * 1000) / 1000
				},
				oklch: {
					l: Math.round(oklch.l * 1000) / 1000,
					c: Math.round(oklch.c * 1000) / 1000,
					h: Math.round(oklch.h * 10) / 10
				},
				css,
				inSrgbGamut: inGamut,
				...(inGamut ? {} : { gamutMappedHex: formatHex(mappedRgba) }),
				relativeLuminance: Math.round(relativeLuminance(mappedRgba) * 10000) / 10000
			};
		}
	};

	const checkColorContrast: AgentTool = {
		name: 'check_color_contrast',
		title: 'Check colour contrast',
		description:
			'Calculates WCAG 2 contrast ratio between foreground and background colours, checks AA and AAA thresholds, and suggests an adjusted foreground when contrast fails.',
		inputSchema: {
			type: 'object',
			properties: {
				foreground: { type: 'string', description: `Foreground text colour. ${COLOR_PARAM_DESC}` },
				background: { type: 'string', description: `Background surface colour. ${COLOR_PARAM_DESC}` },
				large: { type: 'boolean', description: 'Whether the text is large (at least 18pt / 24px regular, or 14pt / 18.5px bold). Default false.' }
			},
			required: ['foreground', 'background'],
			additionalProperties: false
		},
		annotations: { title: 'Check colour contrast', ...READ },
		handler: (args: Record<string, any>) => {
			const { foreground, background, large = false } = args;
			const fg = requireColor(foreground, 'foreground');
			const bg = requireColor(background, 'background');

			const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100;
			const level = contrastLevel(ratio, { large });
			const passesAA = level === 'AA' || level === 'AAA';
			const passesAAA = level === 'AAA';

			const suggestion = passesAA ? undefined : suggestAccessibleForeground(fg, bg, { large });

			return {
				ratio,
				level,
				passesAA,
				passesAAA,
				...(suggestion ? { suggestion } : {})
			};
		}
	};

	const pickTextColor: AgentTool = {
		name: 'pick_text_color',
		title: 'Pick a text colour for a fill',
		description:
			'Picks the text colour that reads on a fill (a label on a bar, text on a badge or a cell): whichever of `dark` and `light` contrasts more with it, dark on a tie. Returns { color, side ("dark" or "light"), ratio (WCAG contrast of that colour on the fill), passesAA (for normal text, or large text with `large`) }. Use it before putting text on a coloured shape; when passesAA is false neither ink reads well enough, so change the fill.',
		inputSchema: {
			type: 'object',
			properties: {
				fill: { type: 'string', description: `The background the text sits on. ${COLOR_PARAM_DESC}` },
				dark: { type: 'string', description: 'Ink for light fills (default #111111, or the house text colour).' },
				light: { type: 'string', description: 'Ink for dark fills (default #ffffff, or the house background colour).' },
				large: { type: 'boolean', description: 'The text is large (at least 24 px, or 18.66 px bold): AA needs 3 instead of 4.5. Default false.' }
			},
			required: ['fill'],
			additionalProperties: false
		},
		annotations: { title: 'Pick a text colour for a fill', ...READ },
		handler: (args: Record<string, any>) => {
			const { fill, dark = '#111111', light = '#ffffff', large = false } = args;
			const bg = requireColor(fill, 'fill');
			requireColor(dark, 'dark');
			requireColor(light, 'light');
			const side = inkSide(bg, { dark, light })!;
			const color = side === 'dark' ? dark : light;
			const ratio = Math.round(contrastRatio(parseColor(color)!, bg) * 100) / 100;
			return { color, side, ratio, passesAA: contrastLevel(ratio, { large }) !== 'fail' };
		}
	};

	const checkColorPalette: AgentTool = {
		name: 'check_color_palette',
		title: 'Check colour palette',
		description:
			'Audits a palette of colours for mutual distinctness under normal vision and colour-vision deficiencies (protanopia, deuteranopia, tritanopia), and checks contrast against a surface.',
		inputSchema: {
			type: 'object',
			properties: {
				colors: {
					type: 'array',
					items: { type: 'string' },
					minItems: 2,
					description: 'List of at least two palette colours to check.'
				},
				surface: { type: 'string', description: `Background / surface colour (default '#ffffff'). ${COLOR_PARAM_DESC}` },
				minDistance: { type: 'number', description: 'Minimum perceptual OKLab distance between series colours (default 0.08).' },
				minContrast: { type: 'number', description: 'Minimum contrast ratio against the surface (default 1.5).' },
				visions: {
					type: 'array',
					items: { type: 'string', enum: ['normal', 'protanopia', 'deuteranopia', 'tritanopia'] },
					description: 'Colour-vision conditions to simulate (defaults to all).'
				}
			},
			required: ['colors'],
			additionalProperties: false
		},
		annotations: { title: 'Check colour palette', ...READ },
		handler: (args: Record<string, any>) => {
			const { colors, surface, minDistance, minContrast, visions } = args;
			if (!Array.isArray(colors) || colors.length < 2) {
				fail('Palette check requires an array of at least 2 colours.');
			}
			for (const c of colors) {
				requireColor(c, 'colors item');
			}
			if (surface !== undefined) {
				requireColor(surface, 'surface');
			}
			return checkPaletteColors(colors, {
				surface,
				minDistance,
				minContrast,
				visions: visions as ColorVision[] | undefined
			});
		}
	};

	const suggestColorHarmony: AgentTool = {
		name: 'suggest_color_harmony',
		title: 'Suggest colour harmony',
		description:
			'Generates harmonic colour combinations (complementary, split-complementary, analogous, triadic, tetradic, square, monochromatic) on an RGB or artistic RYB colour wheel.',
		inputSchema: {
			type: 'object',
			properties: {
				base: { type: 'string', description: `Base colour. ${COLOR_PARAM_DESC}` },
				kind: {
					type: 'string',
					enum: [...HARMONY_KINDS],
					description: 'Harmony arrangement kind.'
				},
				wheel: {
					type: 'string',
					enum: ['rgb', 'ryb'],
					description: 'Colour wheel model: "rgb" (default) or "ryb" (artistic / painterly).'
				},
				spread: { type: 'number', description: 'Angular spread in degrees for analogous or split-complementary harmonies (default 30).' }
			},
			required: ['base', 'kind'],
			additionalProperties: false
		},
		annotations: { title: 'Suggest colour harmony', ...READ },
		handler: (args: Record<string, any>) => {
			const { base, kind, wheel = 'rgb', spread } = args;
			const rgba = requireColor(base, 'base');
			const hex = formatHex(toSrgbGamut(rgba));
			if (!HARMONY_KINDS.includes(kind as HarmonyKind)) {
				fail(`Unknown harmony kind "${kind}"; expected one of ${HARMONY_KINDS.join(', ')}.`);
			}
			const result = colorHarmony(hex, kind as HarmonyKind, {
				wheel: wheel as ColorWheel,
				spread
			});
			return {
				colors: result.map((c) => ({ hex: c.color, angle: c.angle }))
			};
		}
	};

	const blendColors: AgentTool = {
		name: 'blend_colors',
		title: 'Blend colours',
		description:
			'Interpolates between two colours in OKLab, OKLCH, sRGB, or sRGB-linear colour space, either at a single factor t (0–1) or as a multi-step gradient ramp.',
		inputSchema: {
			type: 'object',
			properties: {
				from: { type: 'string', description: `Start colour. ${COLOR_PARAM_DESC}` },
				to: { type: 'string', description: `End colour. ${COLOR_PARAM_DESC}` },
				t: { type: 'number', description: 'Blend position between 0 and 1 (required unless steps is provided).' },
				space: {
					type: 'string',
					enum: ['oklab', 'oklch', 'srgb', 'srgb-linear'],
					description: 'Colour space for interpolation (default "oklab").'
				},
				steps: {
					type: 'integer',
					minimum: 2,
					maximum: 32,
					description: 'When provided, returns this number of evenly spaced colours (2–32) from start to end, ignoring t.'
				}
			},
			required: ['from', 'to'],
			additionalProperties: false
		},
		annotations: { title: 'Blend colours', ...READ },
		handler: (args: Record<string, any>) => {
			const { from, to, t, space = 'oklab', steps } = args;
			requireColor(from, 'from');
			requireColor(to, 'to');

			const validSpaces = ['oklab', 'oklch', 'srgb', 'srgb-linear'] as const;
			type SpaceType = (typeof validSpaces)[number];
			if (!validSpaces.includes(space as SpaceType)) {
				fail(`Unknown space "${space}"; expected one of ${validSpaces.join(', ')}.`);
			}

			if (steps !== undefined) {
				if (!Number.isInteger(steps) || steps < 2 || steps > 32) {
					fail(`"steps" must be an integer between 2 and 32, got ${steps}.`);
				}
				const colors: string[] = [];
				for (let i = 0; i < steps; i++) {
					const factor = i / (steps - 1);
					const mixed = mixColors(from, to, factor, { space: space as SpaceType });
					if (mixed) colors.push(mixed);
				}
				return { colors };
			}

			if (t === undefined || typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > 1) {
				fail(`"t" must be a number between 0 and 1, got ${t}.`);
			}

			return {
				color: mixColors(from, to, t, { space: space as SpaceType })
			};
		}
	};

	const deriveDualColorTool: AgentTool = {
		name: 'derive_dual_color',
		title: 'Derive dual colour',
		description:
			'Automatically derives the opposing scheme colour (light or dark) from a base colour, optionally preserving contrast against specified background surfaces.',
		inputSchema: {
			type: 'object',
			properties: {
				color: DUAL_COLOR_SCHEMA,
				from: {
					type: 'string',
					enum: ['light', 'dark'],
					description: "Which scheme the base colour belongs to ('light' or 'dark'). Default 'light'."
				},
				surfaces: {
					...DUAL_COLOR_SCHEMA,
					description:
						"Background surfaces for light and dark schemes. Default is { light: '#ffffff', dark: '#0b0b0f' }."
				},
				keepContrast: {
					type: 'boolean',
					description:
						'Whether to preserve contrast against the scheme surface. Default true.'
				}
			},
			required: ['color'],
			additionalProperties: false
		},
		annotations: { title: 'Derive dual colour', ...READ },
		handler: (args: Record<string, any>) => {
			const { color, from = 'light', surfaces, keepContrast = true } = args;
			if (from !== 'light' && from !== 'dark') {
				fail(`"from" must be 'light' or 'dark', got "${from}".`);
			}

			const baseDual = requireDualColor(color, 'color');
			const baseHex = from === 'dark' ? baseDual.dark : baseDual.light;

			const resolvedSurfaces: DualColor = surfaces
				? requireDualColor(surfaces, 'surfaces')
				: DEFAULT_SCHEME_SURFACES;

			const derived = deriveDualColor(baseHex, {
				from: from as ColorScheme,
				surfaces: keepContrast ? resolvedSurfaces : undefined
			});

			const lightSurfaceRgba = parseColor(resolvedSurfaces.light)!;
			const darkSurfaceRgba = parseColor(resolvedSurfaces.dark)!;

			const lightRatio =
				Math.round(contrastRatio(parseColor(derived.light)!, lightSurfaceRgba) * 100) / 100;
			const darkRatio =
				Math.round(contrastRatio(parseColor(derived.dark)!, darkSurfaceRgba) * 100) / 100;

			return {
				light: derived.light,
				dark: derived.dark,
				css: formatDualColor(derived),
				contrast: {
					light: lightRatio,
					dark: darkRatio
				}
			};
		}
	};

	const checkDualColorContrastTool: AgentTool = {
		name: 'check_dual_color_contrast',
		title: 'Check dual colour contrast',
		description:
			'Checks WCAG contrast compliance for a foreground and background dual colour across both light and dark modes, reporting issues and suggesting lightness fixes.',
		inputSchema: {
			type: 'object',
			properties: {
				foreground: {
					...DUAL_COLOR_SCHEMA,
					description: `Foreground text colour. ${DUAL_COLOR_PARAM_DESC}`
				},
				background: {
					...DUAL_COLOR_SCHEMA,
					description: `Background surface colour. ${DUAL_COLOR_PARAM_DESC}`
				},
				large: {
					type: 'boolean',
					description:
						'Whether the text is large (at least 18pt / 24px regular, or 14pt / 18.5px bold). Default false.'
				}
			},
			required: ['foreground', 'background'],
			additionalProperties: false
		},
		annotations: { title: 'Check dual colour contrast', ...READ },
		handler: (args: Record<string, any>) => {
			const { foreground, background, large = false } = args;
			const fg = requireDualColor(foreground, 'foreground');
			const bg = requireDualColor(background, 'background');

			const res = checkDualColorContrast(fg, bg, { large });

			let suggestion: { light?: string; dark?: string } | undefined;

			if (res.light.level === 'fail') {
				const lightFg = parseColor(fg.light)!;
				const lightBg = parseColor(bg.light)!;
				const fixed = findAccessibleLightness(lightFg, lightBg, large);
				if (fixed) {
					suggestion = { ...(suggestion ?? {}), light: fixed };
				}
			}

			if (res.dark.level === 'fail') {
				const darkFg = parseColor(fg.dark)!;
				const darkBg = parseColor(bg.dark)!;
				const fixed = findAccessibleLightness(darkFg, darkBg, large);
				if (fixed) {
					suggestion = { ...(suggestion ?? {}), dark: fixed };
				}
			}

			return {
				...res,
				...(suggestion ? { suggestion } : {})
			};
		}
	};

	const exportDualColorsCssTool: AgentTool = {
		name: 'export_dual_colors_css',
		title: 'Export dual colours CSS',
		description:
			'Generates CSS custom property declarations for a collection of dual colours using light-dark(), media query, or class-based dark mode strategies.',
		inputSchema: {
			type: 'object',
			properties: {
				colors: {
					type: 'object',
					minProperties: 1,
					additionalProperties: DUAL_COLOR_SCHEMA,
					description:
						'Dictionary of variable names (without --) to colour values (plain colour, light-dark() string, or { light, dark } object).'
				},
				selector: {
					type: 'string',
					description: "CSS selector for the ruleset. Default ':root'."
				},
				strategy: {
					type: 'string',
					enum: ['light-dark', 'media', 'class'],
					description:
						"CSS export strategy ('light-dark', 'media', or 'class'). Default 'light-dark'."
				},
				darkSelector: {
					type: 'string',
					description: "Dark mode CSS selector when using 'class' strategy. Default '.dark'."
				}
			},
			required: ['colors'],
			additionalProperties: false
		},
		annotations: { title: 'Export dual colours CSS', ...READ },
		handler: (args: Record<string, any>) => {
			const { colors, selector = ':root', strategy = 'light-dark', darkSelector = '.dark' } = args;
			if (!colors || typeof colors !== 'object' || Object.keys(colors).length === 0) {
				fail('"colors" must be an object with at least one colour property.');
			}

			for (const [k, v] of Object.entries(colors)) {
				if (!normalizeDualColor(v)) {
					fail(`Property "${k}" contains invalid colour "${String(v)}".`);
				}
			}

			const css = dualColorsToCss(colors, { selector, strategy, darkSelector });
			return { css };
		}
	};

	const nameColorTool: AgentTool = {
		name: 'name_color',
		title: 'Name colour',
		description:
			'Finds the closest human-readable colour name in OKLab perceptual space from the studio pigment/design palette or CSS named colours, returning the qualified name, matched anchor name, hex, and ΔE OK distance.',
		inputSchema: {
			type: 'object',
			properties: {
				color: { type: 'string', description: COLOR_PARAM_DESC },
				dictionary: {
					type: 'string',
					enum: ['studio', 'css'],
					description: "Dictionary to match against ('studio' curated palette or 'css' standard names). Default 'studio'."
				},
				qualifiers: {
					type: 'boolean',
					description: 'Whether to prepend lightness/chroma modifiers (Pale, Light, Deep, Dark, Muted, Vivid) when distance exceeds 0.065 ΔE OK. Default true.'
				}
			},
			required: ['color'],
			additionalProperties: false
		},
		annotations: { title: 'Name colour', ...READ },
		handler: (args: Record<string, any>) => {
			const { color, dictionary = 'studio', qualifiers = true } = args;
			requireColor(color, 'color');
			if (dictionary !== 'studio' && dictionary !== 'css') {
				fail(`Unknown dictionary "${String(dictionary)}"; expected "studio" or "css".`);
			}
			const result = nameColor(color, {
				dictionary: dictionary as ColorNameDictionary,
				qualifiers: Boolean(qualifiers)
			});
			if (!result) fail(`"${String(color)}" is not a colour I can read.`);
			return result;
		}
	};

	const suggestColorsTool: AgentTool = {
		name: 'suggest_colors',
		title: 'Suggest companion colours and palettes',
		description:
			'Generates gamut-safe OKLCH companion swatch suggestions (with perceptual names and harmony roles) and multi-colour palette sequences around a base colour.',
		inputSchema: {
			type: 'object',
			properties: {
				color: { type: 'string', description: `Base colour. ${COLOR_PARAM_DESC}` },
				count: {
					type: 'integer',
					minimum: 1,
					maximum: 8,
					description: 'Number of companion swatch suggestions to return (1–8). Default 4.'
				},
				paletteCount: {
					type: 'integer',
					minimum: 0,
					maximum: 4,
					description: 'Number of 3-colour palette sequences to return (0–4). Default 2.'
				},
				wheel: {
					type: 'string',
					enum: ['rgb', 'ryb'],
					description: "Colour wheel for hue rotation ('rgb' perceptual default or artistic 'ryb')."
				}
			},
			required: ['color'],
			additionalProperties: false
		},
		annotations: { title: 'Suggest companion colours and palettes', ...READ },
		handler: (args: Record<string, any>) => {
			const { color, count = 4, paletteCount = 2, wheel = 'rgb' } = args;
			requireColor(color, 'color');
			if (!Number.isInteger(count) || count < 1 || count > 8) {
				fail(`"count" must be an integer between 1 and 8, got ${count}.`);
			}
			if (!Number.isInteger(paletteCount) || paletteCount < 0 || paletteCount > 4) {
				fail(`"paletteCount" must be an integer between 0 and 4, got ${paletteCount}.`);
			}
			if (wheel !== 'rgb' && wheel !== 'ryb') {
				fail(`Unknown wheel "${String(wheel)}"; expected "rgb" or "ryb".`);
			}
			const result = suggestColors(color, {
				count,
				paletteCount,
				wheel: wheel as ColorWheel
			});
			if (!result) fail(`"${String(color)}" is not a colour I can read.`);
			return result;
		}
	};

	return {
		id,
		namespace,
		title: 'Colour',
		description:
			'Inspect colours, check contrast and accessibility, audit palettes, name colours, suggest harmonies and companions, and interpolate colour blends.',
		skill: 'pixerate-color',
		tools: [
			inspectColor,
			nameColorTool,
			checkColorContrast,
			pickTextColor,
			checkColorPalette,
			suggestColorHarmony,
			suggestColorsTool,
			blendColors,
			deriveDualColorTool,
			checkDualColorContrastTool,
			exportDualColorsCssTool
		]
	};
}
