import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';

export default defineConfig({
  plugins: [vue(), dts({ entryRoot: 'src', include: ['src/**/*.ts', 'src/**/*.vue'] })],
  build: {
    lib: {
      entry: fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      formats: ['es'],
      fileName: 'index',
      cssFileName: 'style'
    },
    rollupOptions: {
      external: /^(?:(?:vue|vue-router|tdesign-vue-next)(?:\/|$)|@liinokit\/)/
    }
  }
});
