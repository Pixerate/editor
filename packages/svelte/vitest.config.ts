import { defineConfig } from 'vitest/config';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  // Resolve Svelte's client runtime in jsdom tests so components can be
  // mounted; tests marked `@vitest-environment node` still use the server build.
  resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
  test: {
    environment: 'jsdom',
    setupFiles: ['tests/setup-pointer-capture.ts'],
    // Compile Svelte component libraries from node_modules through the plugin. Since
    // vite-plugin-svelte 7 they are no longer inlined for us when tests run from the root
    // `projects` config, and Node then fails on `@xyflow/svelte`'s `.svelte` files.
    server: { deps: { inline: ['@xyflow/svelte'] } },
  },
});
