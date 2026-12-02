import { describe, expect, it } from 'vitest';
import { ToolRegistry, unavailableToolMessage, type AgentTool } from '../src/tools';

const tool = (name: string): AgentTool => ({
	name,
	title: name,
	description: name,
	inputSchema: { type: 'object', properties: {}, additionalProperties: false },
	annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
	handler: () => ({ ok: true })
});

describe('AgentToolProvider.unavailableTool', () => {
	it('turns "Unknown tool" into the reason a provider hides a tool for', async () => {
		let locked = true;
		const registry = new ToolRegistry();
		registry.register({ id: 'doc', tools: () => (locked ? [tool('read')] : [tool('read'), tool('write')]), unavailableTool: (name) => (name === 'write' && locked ? 'The document is locked.' : null) });
		registry.register({ id: 'other', namespace: '', tools: [tool('ping')] });
		expect(unavailableToolMessage('doc__write', 'x')).toBe('Tool "doc__write" is not available now: x');
		for (const name of ['doc__write', 'write']) {
			const r = await registry.callTool(name, {});
			expect(r.isError).toBe(true);
			expect(r.structuredContent).toMatchObject({ error: { code: 'unknown_tool', tool: name, message: `Tool "${name}" is not available now: The document is locked.` } });
		}
		// Not hidden, or another provider's prefix: the usual message.
		expect(JSON.stringify((await registry.callTool('doc__nope', {})).content)).toContain('Unknown tool');
		expect(JSON.stringify((await registry.callTool('other__write', {})).content)).toContain('Unknown tool');
		locked = false;
		expect((await registry.callTool('doc__write', {})).isError).toBeFalsy();
	});
});
