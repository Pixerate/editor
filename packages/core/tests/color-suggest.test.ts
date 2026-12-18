import { describe, it, expect } from 'vitest';
import { deltaEOK, parseColor, suggestColors } from '../src/color';

describe('suggestColors', () => {
	it('returns 4 named companion swatches and 2 palette sequences by default', () => {
		const res = suggestColors('#6a0dad');
		expect(res).not.toBeNull();
		expect(res!.baseHex).toBe('#6a0dad');
		expect(res!.baseName).toBe('Royal Violet');
		expect(res!.swatches).toHaveLength(4);
		expect(res!.palettes).toHaveLength(2);

		const baseRgba = parseColor(res!.baseHex)!;
		for (const sw of res!.swatches) {
			expect(sw.hex).toMatch(/^#[0-9a-f]{6}$/);
			expect(sw.name.length).toBeGreaterThan(0);
			expect(sw.label.length).toBeGreaterThan(0);
			expect(deltaEOK(baseRgba, parseColor(sw.hex)!)).toBeGreaterThan(0.03);
		}
		for (const pal of res!.palettes) {
			expect(pal.colors).toHaveLength(3);
			for (const c of pal.colors) {
				expect(c).toMatch(/^#[0-9a-f]{6}$/);
			}
		}
	});

	it('respects count and paletteCount options as well as RYB wheel', () => {
		const res = suggestColors('#1d4ed8', { count: 6, paletteCount: 4, wheel: 'ryb' });
		expect(res).not.toBeNull();
		expect(res!.swatches).toHaveLength(6);
		expect(res!.palettes).toHaveLength(4);
	});

	it('produces distinct chromatic companions even for near-black and grey inputs', () => {
		for (const base of ['#000000', '#808080', '#ffffff']) {
			const res = suggestColors(base, { count: 4 });
			expect(res).not.toBeNull();
			expect(res!.swatches).toHaveLength(4);
			const unique = new Set(res!.swatches.map((s) => s.hex));
			expect(unique.size).toBe(4);
		}
	});

	it('returns null for unparseable colours', () => {
		expect(suggestColors('definitely-not-a-color')).toBeNull();
		expect(suggestColors(undefined)).toBeNull();
	});
});
