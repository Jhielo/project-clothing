// Production server: the built site, the admin API and the uploaded pictures.
// Run `npm run build` once, then `npm start`.
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { createApi } from './api.ts';

const root = path.resolve(import.meta.dirname, '..');
const dist = path.join(root, 'dist');
const api = createApi(process.env.DATA_DIR ?? path.join(root, 'data'), path.join(import.meta.dirname, 'cutout.ts'));
const port = Number(process.env.PORT ?? 3000);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
};

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('The site is not built yet. Run "npm run build" first.');
  process.exit(1);
}

createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  api(req, res, () => {
    let file = '';
    try {
      file = path.join(dist, decodeURIComponent((req.url ?? '/').split('?')[0]));
    } catch { /* a malformed address falls through to the page */ }
    const found = file.startsWith(dist + path.sep) && fs.statSync(file, { throwIfNoEntry: false })?.isFile();
    if (!found && path.extname(file)) {
      res.statusCode = 404;
      return res.end('Not found');
    }
    if (!found) file = path.join(dist, 'index.html');
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}).listen(port, () => console.log(`BLACKROSE is running: http://localhost:${port}  (admin: http://localhost:${port}/admin)`));
