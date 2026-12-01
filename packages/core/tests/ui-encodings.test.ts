// @vitest-environment jsdom
// How to read each data visual (surreal-ui#38): every chart and diagram type says what each visual
// channel shows and which parts are decoration, in the shape @pixerate/schemas gives `UiEncoding`.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHART_UI_ENCODINGS, uiComponents, type UiEncoding } from '../src/chart';
import { DIAGRAM_UI_ENCODINGS, diagramUiComponents } from '../src/canvas';
import { validateJsonSchema, type JsonSchema } from '../src/tools/schema';

const encodingSchema = JSON.parse(readFileSync(join(__dirname, 'fixtures/ui-encoding.schema.json'), 'utf8')) as JsonSchema;

/** The schema `path` (`series[].values[]`) names in a data contract, or undefined when it names nothing. */
function schemaAt(schema: JsonSchema, path: string): JsonSchema | undefined {
	let at: JsonSchema | undefined = schema;
	for (const part of path.split('.')) {
		const [, name, many] = /^([A-Za-z_][A-Za-z0-9_]*)(\[\])?$/.exec(part) ?? [];
		if (!name || !at) return undefined;
		const props = at.properties as Record<string, JsonSchema> | undefined;
		at = props?.[name];
		if (many) at = at?.type === 'array' ? (at.items as JsonSchema | undefined) : undefined;
	}
	return at;
}

const all = () => [...uiComponents(), ...diagramUiComponents()];

describe('descriptor encodings', () => {
	it('every chart and diagram type has encodings in its descriptor, as the tables give them', () => {
		for (const c of all()) {
			const expected = { ...CHART_UI_ENCODINGS, ...DIAGRAM_UI_ENCODINGS }[c.id as keyof typeof CHART_UI_ENCODINGS & keyof typeof DIAGRAM_UI_ENCODINGS];
			expect(c.descriptor.encodings, c.id).toEqual(expected);
			expect(c.descriptor.encodings!.length, c.id).toBeGreaterThanOrEqual(2);
		}
	});

	it('each encoding validates against @pixerate/schemas and keeps its rule: a field unless decoration', () => {
		for (const c of all())
			for (const e of c.descriptor.encodings!) {
				expect(validateJsonSchema(e, encodingSchema), `${c.id} · ${e.channel}`).toEqual([]);
				expect(e.decoration === true ? e.field === undefined : e.field !== undefined, `${c.id} · ${e.channel}`).toBe(true);
				expect(e.meaning, `${c.id} · ${e.channel}`).toMatch(/\.$/);
			}
	});

	it("each field names data in the type's contract, and every type shows some data", () => {
		for (const c of all()) {
			const props = c.descriptor.contract!.props as JsonSchema;
			const data = c.descriptor.encodings!.filter((e: UiEncoding) => !e.decoration);
			expect(data.length, c.id).toBeGreaterThan(0);
			for (const e of data) expect(schemaAt(props, e.field!), `${c.id}: "${e.field}"`).toBeDefined();
		}
	});
});
