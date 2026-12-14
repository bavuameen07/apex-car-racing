import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { isSecretFile } from './shared/secretFiles.js';

// Everything in public/ is served to every player and copied into the build.
// A private key or password file dropped there by mistake would be published,
// so: the dev server refuses to serve one, and the build stops and says which file.
function noSecretsInPublic() {
  const list = (dir, base = '') =>
    fs.existsSync(dir)
      ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(path.join(dir, e.name), `${base}${e.name}/`) : [`${base}${e.name}`]))
      : [];
  let publicDir = 'public';
  return {
    name: 'no-secrets-in-public',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!isSecretFile((req.url || '').split('?')[0])) return next();
        res.statusCode = 404;
        res.end();
      });
    },
    buildStart() {
      const found = list(publicDir).filter(isSecretFile);
      if (found.length) {
        throw new Error(
          `Refusing to build: ${found.map((f) => `public/${f}`).join(', ')} looks like a private key or credentials file. ` +
            'Everything in public/ is published to every player. Move it out of the project (for example to your user folder) and build again.',
        );
      }
    },
  };
}

const SERVER = process.env.GAME_SERVER || 'http://localhost:3001';

export default defineConfig({
  plugins: [react(), noSecretsInPublic()],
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
