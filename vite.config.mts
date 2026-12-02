// Builds the webview UI into dist/webview/webview.js and webview.css.
// File names have no hashes, because the extension host writes them into the webview's HTML.
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Relative paths: the webview loads files from a vscode-webview:// URL, not from a server root.
  base: './',
  build: {
    // No preload helper: grammars are loaded with plain import(), relative to webview.js.
    modulePreload: false,
    outDir: 'dist/webview',
    emptyOutDir: true,
    target: 'es2023',
    cssCodeSplit: false,
    sourcemap: true,
    // The main bundle holds React, CodeMirror, and Shiki's core (about 600 kB); grammars and
    // built-in themes are separate files loaded when needed.
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: 'src/webview/main.tsx',
      output: {
        entryFileNames: 'webview.js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'webview[extname]',
      },
    },
  },
});
