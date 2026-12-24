import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // always run the playground on this repo's engine, not a published qarjs
      qarjs: fileURLToPath(new URL('../src/qar.js', import.meta.url)),
    },
  },
});
