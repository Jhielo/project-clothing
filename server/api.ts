import { fork, type ChildProcess } from 'node:child_process';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { Product, Session, Variant } from '../src/types.ts';

const MAX_IMAGE = 12 * 1024 * 1024;
const MAX_JSON = 256 * 1024;
/** The cut-out model looks at 1024 × 1024 pixels, three bytes each. */
const CUTOUT_BYTES = 1024 * 1024 * 3;
const CUTOUT_WAIT = 60_000;
const SESSION_DAYS = 14;
const TYPES: Record<string, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };
const UPLOAD = /^\/uploads\/([a-z0-9-]+\.(webp|png|jpg))$/;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Auth = { secret: string; salt?: string; hash?: string };
type Next = (err?: unknown) => void;

/** Hands pictures to the cut-out process and starts it when needed. */
function createCutter(script: string) {
  type Reply = { id: number; mask?: Uint8Array; error?: string };
  const waiting = new Map<number, (reply: Reply) => void>();
  let child: ChildProcess | null = null, next = 1;

  function start() {
    const c = fork(script, [], { serialization: 'advanced', execArgv: [] });
    const gone = () => {
      if (child === c) child = null;
      waiting.forEach((done, id) => done({ id, error: 'The cut-out process stopped.' }));
    };
    c.on('message', (reply: Reply) => waiting.get(reply.id)?.(reply));
    c.on('error', gone);
    c.on('exit', gone);
    return c;
  }
  return (pixels: Buffer) =>
    new Promise<Buffer>((resolve, reject) => {
      const id = next++;
      const timer = setTimeout(() => waiting.get(id)?.({ id, error: 'The cut-out took too long.' }), CUTOUT_WAIT);
      waiting.set(id, (reply) => {
        clearTimeout(timer);
        waiting.delete(id);
        if (reply.mask) return resolve(Buffer.from(reply.mask));
        console.error(reply.error);
        reject(new HttpError(503, 'The automatic cut-out is not available on this server.'));
      });
      child ??= start();
      child.send({ id, pixels: new Uint8Array(pixels) }, (e) => { if (e) waiting.get(id)?.({ id, error: String(e) }); });
    });
}

/**
 * Handles /api/* and /uploads/*, and passes everything else on.
 * The same function runs inside the Vite dev server and the production server.
 */
export function createApi(dataDir: string, cutoutScript: string) {
  const cutOut = createCutter(cutoutScript);
  const uploads = path.join(dataDir, 'uploads');
  const catalogFile = path.join(dataDir, 'catalog.json');
  const authFile = path.join(dataDir, 'auth.json');
  fs.mkdirSync(uploads, { recursive: true });

  // ---- storage ----
  function readJson<T>(file: string, fallback: T): T {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      // Only a missing file counts as empty. A damaged one must fail, or the next save would wipe it.
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return fallback;
      throw e;
    }
    return JSON.parse(text) as T;
  }

  function writeJson(file: string, value: unknown) {
    const tmp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
    for (let attempt = 0; ; attempt++) {
      try {
        return fs.renameSync(tmp, file);
      } catch (e) {
        // OneDrive and virus scanners briefly lock files on Windows.
        if (attempt >= 8) {
          fs.rmSync(tmp, { force: true });
          throw e;
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
      }
    }
  }

  const readCatalog = () => readJson<Product[]>(catalogFile, []);
  const picturesOf = (list: Product[]) => new Set(list.flatMap((p) => p.variants.flatMap((v) => [v.front, v.back])).filter(Boolean));

  /** Saves the catalog, then removes pictures that this change stopped using. */
  function saveCatalog(before: Product[], after: Product[]) {
    writeJson(catalogFile, after);
    const used = picturesOf(after);
    for (const url of picturesOf(before)) {
      const name = UPLOAD.exec(url)?.[1];
      if (name && !used.has(url)) fs.rmSync(path.join(uploads, name), { force: true });
    }
  }

  // ---- sign in ----
  const envPassword = process.env.ADMIN_PASSWORD ?? '';
  const sha = (s: string) => createHash('sha256').update(s).digest();
  const failures = new Map<string, { count: number; until: number }>();

  function auth(): Auth {
    const saved = readJson<Auth | null>(authFile, null);
    if (saved) return saved;
    const fresh = { secret: randomBytes(32).toString('hex') };
    writeJson(authFile, fresh);
    return fresh;
  }
  const hasPassword = (a: Auth) => Boolean(envPassword || a.hash);

  function checkPassword(a: Auth, password: string) {
    if (envPassword) return timingSafeEqual(sha(password), sha(envPassword));
    if (!a.hash || !a.salt) return false;
    return timingSafeEqual(scryptSync(password, a.salt, 64), Buffer.from(a.hash, 'hex'));
  }

  // The signature covers the password, so changing it signs every device out.
  const sign = (a: Auth, expires: string) =>
    createHmac('sha256', a.secret).update(`${expires}|${envPassword || a.hash}`).digest('hex');

  function isAuthed(req: IncomingMessage) {
    const token = /(?:^|;\s*)session=(\d+)\.([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '');
    if (!token || Number(token[1]) < Date.now()) return false;
    const a = auth();
    return hasPassword(a) && timingSafeEqual(Buffer.from(token[2]), Buffer.from(sign(a, token[1])));
  }

  function setSession(req: IncomingMessage, res: ServerResponse, a: Auth | null) {
    const age = a ? SESSION_DAYS * 86400 : 0;
    const expires = String(Date.now() + age * 1000);
    const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
    res.setHeader('Set-Cookie', `session=${a ? `${expires}.${sign(a, expires)}` : ''}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Strict${secure}`);
  }

  /** Only someone sitting at this computer may choose the first password. */
  function isLocal(req: IncomingMessage) {
    const host = (req.headers.host ?? '').replace(/:\d+$/, '');
    const from = (req.socket.remoteAddress ?? '').replace('::ffff:', '');
    const proxied = req.headers['x-forwarded-for'] || req.headers.forwarded;
    return !proxied && ['localhost', '127.0.0.1', '[::1]'].includes(host) && ['127.0.0.1', '::1'].includes(from);
  }

  // ---- input ----
  function body(req: IncomingMessage, limit: number) {
    return new Promise<Buffer>((resolve, reject) => {
      const parts: Buffer[] = [];
      let size = 0;
      req.on('data', (part: Buffer) => {
        size += part.length;
        if (size > limit) reject(new HttpError(413, 'That file is too large.'));
        else parts.push(part);
      });
      req.on('end', () => resolve(Buffer.concat(parts)));
      req.on('error', reject);
    });
  }
  async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
    try {
      const value = JSON.parse((await body(req, MAX_JSON)).toString('utf8'));
      if (value && typeof value === 'object') return value;
    } catch (e) {
      if (e instanceof HttpError) throw e;
    }
    throw new HttpError(400, 'The request was not valid.');
  }

  const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  function picture(v: unknown) {
    const url = text(v, 200);
    if (!url) return '';
    const name = UPLOAD.exec(url)?.[1];
    if (!name || !fs.existsSync(path.join(uploads, name))) throw new HttpError(400, 'A picture is missing. Add it again.');
    return url;
  }

  function parseProduct(v: Record<string, unknown>, id: string): Product {
    const name = text(v.name, 80);
    if (!name) throw new HttpError(400, 'Give this piece a name.');
    const link = text(v.link, 500);
    if (link && !/^(https?:\/\/|mailto:)/i.test(link)) throw new HttpError(400, 'The order link must start with https://');
    const list = Array.isArray(v.variants) ? (v.variants as Record<string, unknown>[]).slice(0, 12) : [];
    const variants: Variant[] = list.map((x) => {
      const front = picture(x?.front);
      if (!front) throw new HttpError(400, 'Every colour needs a front picture.');
      const wall = text(x.wall, 7);
      return { name: text(x.name, 30) || 'Colour', wall: /^#[0-9a-f]{6}$/i.test(wall) ? wall : '#303238', front, back: picture(x.back) };
    });
    if (!variants.length) throw new HttpError(400, 'Add at least one picture.');
    return {
      id, name, variants, link,
      headline: text(v.headline, 80),
      desc: text(v.desc, 600),
      price: text(v.price, 30),
      sizes: (Array.isArray(v.sizes) ? v.sizes : []).map((s) => text(s, 12)).filter(Boolean).slice(0, 16),
      visible: v.visible !== false,
    };
  }

  function newId(name: string, list: Product[]) {
    const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'piece';
    let id = base;
    for (let n = 2; list.some((p) => p.id === id); n++) id = `${base}-${n}`;
    return id;
  }

  /** Trusts the bytes, not the file name or the declared type. */
  function imageKind(b: Buffer) {
    if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
    throw new HttpError(415, 'Use a PNG, JPG or WebP picture.');
  }

  // ---- routes ----
  function send(res: ServerResponse, status: number, value: unknown) {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(value));
  }

  async function route(req: IncomingMessage, res: ServerResponse, url: string) {
    const method = req.method ?? 'GET';
    const call = `${method} ${url}`;

    if (method === 'GET' || method === 'HEAD') {
      const file = UPLOAD.exec(url);
      if (file) {
        const full = path.join(uploads, file[1]);
        if (!fs.existsSync(full)) throw new HttpError(404, 'Picture not found.');
        res.setHeader('Content-Type', TYPES[file[2]]);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        // File names are random and never reused, so browsers can keep them forever.
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        if (method === 'HEAD') return void res.end();
        return void fs.createReadStream(full).on('error', () => res.destroy()).pipe(res);
      }
      if (url === '/api/catalog') return send(res, 200, readCatalog().filter((p) => p.visible));
      if (url === '/api/admin/session') {
        const needsSetup = !hasPassword(auth());
        return send(res, 200, { authed: isAuthed(req), needsSetup, canSetup: needsSetup && isLocal(req) } satisfies Session);
      }
    } else if (req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) {
      throw new HttpError(403, 'Request blocked: it came from another site.');
    }

    if (call === 'POST /api/admin/setup') {
      const password = String((await json(req)).password ?? '');
      const a = auth();
      if (hasPassword(a)) throw new HttpError(409, 'A password is already set. Sign in instead.');
      if (!isLocal(req)) throw new HttpError(403, 'Choose the first password on the computer that runs the site, or set ADMIN_PASSWORD.');
      if (password.length < 8) throw new HttpError(400, 'Use at least 8 characters.');
      const salt = randomBytes(16).toString('hex');
      const next = { secret: a.secret, salt, hash: scryptSync(password, salt, 64).toString('hex') };
      writeJson(authFile, next);
      setSession(req, res, next);
      return send(res, 200, { ok: true });
    }
    if (call === 'POST /api/admin/login') {
      const who = req.socket.remoteAddress ?? '';
      const tries = failures.get(who);
      if (tries && tries.count >= 8 && tries.until > Date.now()) throw new HttpError(429, 'Too many tries. Wait a minute.');
      const password = String((await json(req)).password ?? '');
      const a = auth();
      if (!hasPassword(a) || !checkPassword(a, password)) {
        const count = tries && tries.until > Date.now() ? tries.count + 1 : 1;
        failures.set(who, { count, until: Date.now() + 60_000 });
        throw new HttpError(401, 'Wrong password.');
      }
      failures.delete(who);
      setSession(req, res, a);
      return send(res, 200, { ok: true });
    }

    if (!url.startsWith('/api/admin/')) throw new HttpError(404, 'Not found.');
    if (!isAuthed(req)) throw new HttpError(401, 'Sign in again.');

    if (call === 'POST /api/admin/logout') {
      setSession(req, res, null);
      return send(res, 200, { ok: true });
    }
    if (call === 'GET /api/admin/products') return send(res, 200, readCatalog());
    if (call === 'POST /api/admin/uploads') {
      const data = await body(req, MAX_IMAGE);
      const name = `${randomBytes(12).toString('hex')}.${imageKind(data)}`;
      fs.writeFileSync(path.join(uploads, name), data);
      return send(res, 201, { url: `/uploads/${name}` });
    }
    if (call === 'POST /api/admin/cutout') {
      const pixels = await body(req, CUTOUT_BYTES);
      if (pixels.length !== CUTOUT_BYTES) throw new HttpError(400, 'The request was not valid.');
      const mask = await cutOut(pixels);
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
      return void res.end(mask);
    }
    // The body is read before the catalog, so each read-change-write below runs without interruption.
    if (call === 'POST /api/admin/products') {
      const input = await json(req);
      const list = readCatalog();
      const product = parseProduct(input, newId(text(input.name, 80), list));
      saveCatalog(list, [...list, product]);
      return send(res, 201, product);
    }
    if (call === 'PUT /api/admin/order') {
      const ids = (await json(req)).ids;
      if (!Array.isArray(ids)) throw new HttpError(400, 'The request was not valid.');
      const list = readCatalog();
      const rank = (p: Product) => (ids.includes(p.id) ? ids.indexOf(p.id) : ids.length);
      const sorted = [...list].sort((a, b) => rank(a) - rank(b));
      saveCatalog(list, sorted);
      return send(res, 200, sorted);
    }
    const id = /^\/api\/admin\/products\/([a-z0-9-]+)$/.exec(url)?.[1];
    if (id && (method === 'PUT' || method === 'DELETE')) {
      const input = method === 'PUT' ? await json(req) : null;
      const list = readCatalog();
      if (!list.some((p) => p.id === id)) throw new HttpError(404, 'This piece no longer exists.');
      if (!input) {
        saveCatalog(list, list.filter((p) => p.id !== id));
        return send(res, 200, { ok: true });
      }
      const product = parseProduct(input, id);
      saveCatalog(list, list.map((p) => (p.id === id ? product : p)));
      return send(res, 200, product);
    }
    throw new HttpError(404, 'Not found.');
  }

  return (req: IncomingMessage, res: ServerResponse, next: Next) => {
    const url = (req.url ?? '/').split('?')[0];
    if (!url.startsWith('/api/') && !url.startsWith('/uploads/')) return next();
    route(req, res, url).catch((e: unknown) => {
      const known = e instanceof HttpError;
      if (!known) console.error(e);
      if (res.headersSent) return res.destroy();
      // Stop reading an oversized upload instead of receiving all of it.
      if (known && e.status === 413) res.setHeader('Connection', 'close');
      send(res, known ? e.status : 500, { error: known ? e.message : 'Something went wrong on the server. Check its window for details.' });
    });
  };
}
