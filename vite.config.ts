import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
  },
  define: {
    'process.env.GEMINI_API_KEY': JSON.stringify(process.env.GEMINI_API_KEY),
  },
  resolve: {
    alias: {
      src: "/src",
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5000,
    strictPort: true,
    // Keep earlier local report exports out of the development static server too.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/generated-artifacts/merch-*'] },
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
      '/objects': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});