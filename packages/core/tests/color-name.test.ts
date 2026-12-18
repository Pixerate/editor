import { describe, it, expect } from 'vitest';
import { nameColor, STUDIO_COLOR_NAMES } from '../src/color';

describe('nameColor', () => {
	it('matches exact studio anchor colours with zero deltaE', () => {
		const violet = nameColor('#6a0dad');
		expect(violet).not.toBeNull();
		expect(violet?.name).toBe('Royal Violet');
		expect(violet?.baseName).toBe('Royal Violet');
		expect(violet?.matchedHex).toBe('#6a0dad');
		expect(violet?.deltaE).toBe(0);
		expect(violet?.dictionary).toBe('studio');
	});

	it('adds lightness and chroma qualifiers for distant chromatic colours', () => {
		const darkBlue = nameColor('#0b2f5a');
		expect(darkBlue).not.toBeNull();
		expect(darkBlue?.deltaE).toBeGreaterThan(0);
		expect(darkBlue?.name).toMatch(/^(Deep|Dark) /);

		const lightBlue = nameColor('#7dd3fc');
		expect(lightBlue).not.toBeNull();
		expect(lightBlue?.name).toMatch(/^(Pale|Light) /);

		const unqual = nameColor('#7dd3fc', { qualifiers: false });
		expect(unqual?.name).toBe(unqual?.baseName);
	});

	it('keeps achromatic colours unqualified and stable', () => {
		expect(nameColor('#ffffff')?.name).toBe('Snow');
		expect(nameColor('#09090b')?.name).toBe('Obsidian');
		const midGrey = nameColor('#808080');
		expect(midGrey).not.toBeNull();
		expect(midGrey?.name).not.toMatch(/^(Pale|Light|Deep|Dark|Muted|Vivid) /);
	});

	it('supports CSS named colour dictionary', () => {
		const css = nameColor('#6495ed', { dictionary: 'css' });
		expect(css).not.toBeNull();
		expect(css?.baseName).toBe('cornflowerblue');
		expect(css?.deltaE).toBe(0);
		expect(css?.dictionary).toBe('css');
	});

	it('does not stack a qualifier on CSS names that already carry one', () => {
		const res = nameColor('#002200', { dictionary: 'css' });
		expect(res?.baseName).toBe('darkslategray');
		expect(res?.deltaE).toBeGreaterThan(0.065);
		expect(res?.name).toBe('darkslategray');
		// A base name without a qualifier still gets one.
		expect(nameColor('#330000', { dictionary: 'css' })?.name).toBe('Dark maroon');
	});

	it('accepts multiple CSS input formats and rejects unreadable strings', () => {
		const fromOklch = nameColor('oklch(62% 0.19 250)');
		expect(fromOklch?.hex).toMatch(/^#[0-9a-f]{6}$/);
		expect(nameColor('not-a-color')).toBeNull();
		expect(nameColor(null)).toBeNull();
		expect(STUDIO_COLOR_NAMES.length).toBeGreaterThan(50);
	});
});
