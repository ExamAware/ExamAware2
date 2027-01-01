import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { preload: 'src/preload.ts' },
  format: ['cjs'],
  dts: true,
  clean: false,
  sourcemap: true,
  splitting: false,
  target: 'es2022',
  outDir: 'dist',
  external: ['electron'],
  outExtension: () => ({ js: '.cjs' })
});
