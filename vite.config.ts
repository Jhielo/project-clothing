import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { createApi } from './server/api.ts';

// Runs the admin API inside the dev server, so `npm run dev` is the only command needed.
const api = (): Plugin => ({
  name: 'blackrose-api',
  configureServer(server) {
    server.middlewares.use(createApi(process.env.DATA_DIR ?? path.resolve(import.meta.dirname, 'data'), path.resolve(import.meta.dirname, 'server/cutout.ts')));
  },
});

export default defineConfig({
  plugins: [react(), api()],
  server: {
    watch: { ignored: ['**/data/**', '**/legacy/**'] },
    // Vite can serve any project file while developing. Keep the password file and server code out of reach.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/server/**'] },
  },
  build: { chunkSizeWarningLimit: 600 },
});
