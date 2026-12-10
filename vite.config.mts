import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Builds the Chrome extension into dist/ (load that folder unpacked). public/ holds manifest.json, fonts and logos.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  build: { rollupOptions: { input: 'newtab.html' }, modulePreload: false, chunkSizeWarningLimit: 800 }, // loads from disk, size is fine
});
