import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER = process.env.GAME_SERVER || 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true, // 0.0.0.0 so other devices on the Wi-Fi can open the dev server
    port: 5173,
    proxy: {
      '/socket.io': { target: SERVER, ws: true, changeOrigin: true },
      '/api': { target: SERVER, changeOrigin: true },
    },
  },
  preview: { host: true, port: 4173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('rapier')) return 'physics';
          if (id.includes('three') || id.includes('@react-three') || id.includes('postprocessing')) return 'three';
        },
      },
    },
  },
});
