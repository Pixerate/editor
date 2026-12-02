// Chart paradigms as UI components (Pixerate/surreal-ui#38): `chart-3d` runs as a sandboxed page on
// the three kit, names the chrome a host draws around it, and falls back to a table.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHART_3D_UI_VIEWS, CHART_UI_PARADIGM_ENCODINGS, uiParadigms } from '../src/chart/ui-paradigms.js';
import { THREE_KIT } from '../src/three-kit/index.js';
import { validateJsonSchema, type JsonSchema } from '../src/tools/schema.js';

const descriptorSchema = JSON.parse(readFileSync(join(__dirname, 'fixtures/ui-descriptor.schema.json'), 'utf8')) as JsonSchema;
const kits = { 'three-kit': THREE_KIT };
const chart3d = () => uiParadigms().find((p) => p.id === 'chart-3d')!;

describe('chart-3d descriptor', () => {
	it('is a paradigm on an html-page engine that names its kit, needs, chrome, fallback and encodings', () => {
		const d = chart3d().descriptor;
		expect(validateJsonSchema(d, descriptorSchema)).toEqual([]);
		expect(d).toMatchObject({ implements: 'chart-3d', group: 'paradigm', platforms: ['html-page'], kits: ['three-kit'], needs: ['script', 'webgl'], fallback: 'table' });
		expect(d.encodings).toEqual(CHART_UI_PARADIGM_ENCODINGS['chart-3d']);
		expect(d.contentHash).toMatch(/^h1-/);
		expect(uiParadigms()[0]!.descriptor.contentHash).toBe(d.contentHash);
	});

	it("binds its chrome to a state field, with a label for every value the field takes", () => {
		const d = chart3d().descriptor;
		const state = d.contract!.state!;
		for (const part of d.chrome) {
			const field = state.find((s) => s.name === part.binds);
			expect(field, part.role).toBeDefined();
			const values = (field!.schema as { enum: string[] }).enum;
			expect(values.sort()).toEqual(Object.keys(CHART_3D_UI_VIEWS).sort());
			expect(Object.keys(part.labels!).sort()).toEqual(values.sort());
			expect(d.contract!.events!.some((e) => e.name === field!.event)).toBe(true);
		}
		expect(d.chrome).toEqual([{ implements: 'toggle-group', role: 'View', binds: 'view', labels: { front: 'Front', angled: 'Angled', top: 'From above' } }]);
	});

	it('marks perspective, light and shadow as decoration, and every field is in its data', () => {
		const props = chart3d().descriptor.contract!.props as { properties: Record<string, unknown> };
		for (const e of chart3d().descriptor.encodings!) {
			if (e.decoration) expect(e.field).toBeUndefined();
			else expect(Object.keys(props.properties)).toContain(e.field!.split(/[.[]/)[0]);
		}
		expect(chart3d().descriptor.encodings!.filter((e) => e.decoration).map((e) => e.channel)).toEqual(['Perspective, light and shadow']);
	});
});

describe('chart-3d page and fallback', () => {
	it('is one standalone page that inlines the kit and allows no requests', () => {
		const html = chart3d().page(chart3d().descriptor.example, { kits, theme: 'dark', colors: { accent: '#d946ef' } });
		expect(html.startsWith('<!doctype html>')).toBe(true);
		expect(html).toContain(`default-src 'none'`);
		expect(html).toContain(THREE_KIT.slice(0, 200));
		expect(html).toContain('pixerateThree.mountChart3d(');
		expect(html).toContain('"theme":"dark"');
		expect(html).toContain('"accent":"#d946ef"');
		expect(html).not.toMatch(/<script[^>]+src=|<link[^>]+href=/);
		expect(html.match(/<\/script>/g)).toHaveLength(2);
	});

	it('keeps data from closing its script', () => {
		const data = { categories: ['</script><script>alert(1)</script>'], series: [{ name: 'A', values: [1] }], title: 'Q & <A>' };
		const html = chart3d().page(data, { kits });
		expect(html.match(/<\/script>/g)).toHaveLength(2);
		expect(html).toContain('<title>Q &amp; &lt;A></title>');
	});

	it('says what is wrong with the data or a missing kit', () => {
		expect(() => chart3d().page({ categories: ['A'], series: [{ name: 'S', values: [1, 2] }] }, { kits })).toThrow(/series "S" has 2 values for 1 categories/);
		expect(() => chart3d().page({ categories: ['A'], series: [{ name: 'S', values: [1] }], view: 'side' }, { kits })).toThrow(/invalid data/);
		expect(() => chart3d().page(chart3d().descriptor.example, { kits: {} })).toThrow(/kits\["three-kit"\]/);
	});

	it('falls back to a table of categories by series', () => {
		expect(chart3d().fallback(chart3d().descriptor.example)).toEqual({
			implements: 'table',
			props: {
				caption: 'Quarterly revenue (k)',
				columns: ['', '2025', '2026'],
				rows: [
					['Q1', 120, 140],
					['Q2', 135, 152],
					['Q3', 128, 149],
					['Q4', 160, 181]
				],
				rowHeaders: true
			}
		});
	});
});
