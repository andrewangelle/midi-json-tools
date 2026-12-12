import { fileURLToPath } from 'node:url';
import tsConfigPaths from 'vite-tsconfig-paths';
import { defineConfig } from 'vitest/config';

// Each package keeps its oracles in its own `oracles/` directory and runs them
// with this config from its own directory. They import
// the workspace packages from their source, not their built `dist`, so that
// the gap check's changes to `src` reach every oracle.
const source = (path: string) =>
  fileURLToPath(new URL(`./packages/${path}`, import.meta.url));

export default defineConfig({
  plugins: [tsConfigPaths()],
  resolve: {
    alias: {
      '@midi-json-tools/test-utils': source('test-utils/src/index.ts'),
      '@midi-json-tools/types': source('types/src/index.ts'),
      '@midi-json-tools/encode-midi-event': source('encode-midi-event/src/index.ts'),
      '@midi-json-tools/json-to-midi': source('json-to-midi/src/index.ts'),
      '@midi-json-tools/midi-to-json': source('midi-to-json/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['**/oracles/**/*.oracle.ts'],
  },
});
