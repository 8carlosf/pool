import tailwindcss from '@tailwindcss/vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Writes the service worker, with a list of every file the game needs. */
const offline: Plugin = {
  name: 'offline',
  apply: 'build',
  generateBundle: {
    order: 'post',
    handler(_, bundle) {
      const files = ['./', 'manifest.webmanifest', 'icon.svg', ...Object.keys(bundle).filter(f => !f.endsWith('.html'))];
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const CACHE = 'pool-${Date.now()}', FILES = ${JSON.stringify(files)}\n${readFileSync('src/offline.js', 'utf8')}` });
    },
  },
};

export default defineConfig({
  base: './',
  plugins: [tailwindcss(), svelte(), offline],
  build: { chunkSizeWarningLimit: 800 },
  test: { include: ['src/**/*.test.ts'] },
});
