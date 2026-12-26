import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    port: 4173,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          const normalized = id.replace(/\\/g, '/');

          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/react-router-dom/') ||
            normalized.includes('/node_modules/react-router/') ||
            normalized.includes('/node_modules/@remix-run/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (normalized.includes('/node_modules/@tanstack/')) {
            return 'query-vendor';
          }
          if (
            normalized.includes('/node_modules/react-hook-form/') ||
            normalized.includes('/node_modules/@hookform/') ||
            normalized.includes('/node_modules/zod/')
          ) {
            return 'forms-vendor';
          }
          if (
            normalized.includes('/node_modules/leaflet/') ||
            normalized.includes('/node_modules/react-leaflet/') ||
            normalized.includes('/node_modules/@react-leaflet/')
          ) {
            return 'leaflet-vendor';
          }
          if (
            normalized.includes('/node_modules/recharts/') ||
            normalized.includes('/node_modules/d3-') ||
            normalized.includes('/node_modules/victory-vendor/')
          ) {
            return 'recharts-vendor';
          }
          return undefined;
        },
      },
    },
  },
});
