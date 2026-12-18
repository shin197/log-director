import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
export default defineConfig(({ mode }) => ({
  base: './',
  build: mode === 'singlefile' ? {} : {
    rollupOptions: { output: { manualChunks(id) {
      if (/node_modules\/(prosemirror-|orderedmap|rope-sequence)/.test(id)) return 'rich-text';
      if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
    } } },
  },
  plugins: mode === 'singlefile' ? [viteSingleFile()] : [],
}));