import './show.css';
import { theme } from './color';
import { blob, pour, wave, type Shape } from './liquid';

/** What is on screen: one picture in front of one backdrop. */
export type Look = { src: string; wall: string; alt: string };
/**
 * How the next look arrives.
 * - color: paint pours out of a point on screen, over the backdrop first and then over the garment.
 * - piece: all pieces hang on one large wheel, which turns to the next one. 1 is onwards, -1 is back.
 * - turn: slanted slashes open to the other side of the garment.
 */
export type Move = { kind: 'color'; x: number; y: number } | { kind: 'piece' | 'turn'; dir: 1 | -1 };
export type Pose = {
  /** The garment has moved aside to make room for the text. */
  aside: boolean;
  closeup: boolean;
  /** Height of the controls at the bottom of a phone screen. */
  panel: number;
};
export type Show = ReturnType<typeof createShow>;

type Picture = { width: number; height: number; cropped: boolean; shadow: string };
type Rect = { x: number; y: number; h: number };
type Wall = { root: HTMLElement; word: HTMLElement; color: string };
/** `root` hides the garment when it leaves, `reveal` uncovers it when it arrives, and `slide` moves it. */
type Figure = { root: HTMLElement; reveal: HTMLElement; slide: HTMLElement; shade: HTMLElement; figure: HTMLElement; picture: Picture; leaving: boolean };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// Lets the browser animate --p smoothly. Older browsers jump to the new look instead.
try {
  CSS.registerProperty({ name: '--p', syntax: '<number>', inherits: true, initialValue: '1' });
} catch { /* Already registered, or not supported. */ }

const pictures = new Map<string, Promise<Picture>>();
/** Loads a picture completely, so it can appear without a flash, and draws its shadow. */
function prepare(src: string) {
  let entry = pictures.get(src);
  if (!entry) {
    entry = (async () => {
      const img = new Image();
      img.src = src;
      await img.decode();
      return { width: img.naturalWidth, height: img.naturalHeight, ...outline(img) };
    })();
    entry.catch(() => pictures.delete(src));
    pictures.set(src, entry);
  }
  return entry;
}

/** A soft shadow in the shape of the garment, drawn once so that nothing has to be blurred while moving. */
function outline(img: HTMLImageElement) {
  const h = 150, w = Math.max(8, Math.round((h * img.naturalWidth) / img.naturalHeight)), pad = 30, W = w + pad * 2, H = h + pad * 2;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, pad, pad, w, h);
  const image = ctx.getImageData(0, 0, W, H);
  let a = Float32Array.from({ length: W * H }, (_, i) => image.data[i * 4 + 3]);
  let bottom = 0;
  for (let x = 0; x < w; x++) if (a[(pad + h - 2) * W + pad + x] > 127) bottom++;
  for (let pass = 0; pass < 6; pass++) {
    const step = pass % 2 ? W : 1, lines = pass % 2 ? W : H, count = pass % 2 ? H : W, r = 6, next = new Float32Array(W * H);
    for (let l = 0; l < lines; l++) {
      const start = pass % 2 ? l : l * W;
      let sum = 0;
      for (let i = -r; i < count; i++) {
        if (i + r < count) sum += a[start + (i + r) * step];
        if (i - r - 1 >= 0) sum -= a[start + (i - r - 1) * step];
        if (i >= 0) next[start + i * step] = sum / (2 * r + 1);
      }
    }
    a = next;
  }
  a.forEach((v, i) => image.data.set([0, 0, 0, v], i * 4));
  ctx.putImageData(image, 0, 0);
  // Cut off at the bottom, like a photo that ends at the hips.
  return { cropped: bottom / w > 0.12, shadow: canvas.toDataURL() };
}

const BANDS = 13;
/**
 * Slanted slashes, like the stripes on the sleeves, that open one after another until everything shows.
 * `open` shows the new side, `closed` hides the old one behind it. With `edge` only the leading edge of each slash is visible, which draws the shine.
 */
function slashes(dir: 1 | -1, part: 'open' | 'closed' | 'edge') {
  const edge = part === 'edge', [seen, hidden] = part === 'closed' ? ['#0000', '#000'] : ['#000', '#0000'];
  const stops: string[] = [], w = 100 / BANDS;
  for (let i = 0; i < BANDS; i++) {
    const open = `clamp(0, var(--p) * 2.4 - ${((i / (BANDS - 1)) * 1.4).toFixed(3)}, 1)`;
    const start = `${(i * w).toFixed(3)}%`, line = `calc(${(i * w).toFixed(3)}% + ${(w + (edge ? 0 : 0.05)).toFixed(3)}% * ${open})`;
    if (edge) {
      const tail = `calc(${(i * w).toFixed(3)}% + ${w.toFixed(3)}% * ${open} * ${open})`;
      stops.push(`#0000 ${start}`, `#0000 ${tail}`, `#000 ${line}`, `#0000 ${line}`);
    } else stops.push(`${seen} ${start}`, `${seen} ${line}`, `${hidden} ${line}`, `${hidden} ${((i + 1) * w).toFixed(3)}%`);
  }
  return `linear-gradient(${dir > 0 ? 108 : 288}deg, ${stops.join(', ')})`;
}
const setMask = (el: HTMLElement, value: string) => {
  el.style.setProperty('-webkit-mask-image', value);
  el.style.setProperty('mask-image', value);
};

const node = (parent: HTMLElement, name: string, tag = 'div') => {
  const el = document.createElement(tag);
  el.className = name;
  parent.append(el);
  return el;
};

/** Shows garments as plain pictures at full quality, and moves between them. */
export function createShow(host: HTMLElement, { preview = false, onChange }: { preview?: boolean; onChange?: (look: Look) => void } = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const back = node(host, 'layer'), front = node(host, 'layer');
  let walls: Wall[] = [], figures: Figure[] = [], pose: Pose = { aside: false, closeup: false, panel: 0 };
  let W = 1, H = 1, raf = 0, last = 0, turn = 0, gone = false, now = '';
  const running = new Set<() => void>();
  // Where the pointer is, from -1 to 1, and the smoothed version that things follow.
  const aim = { x: 0, y: 0 }, eye = { x: 0, y: 0 };
  // 0 is centred, 1 is aside. 0 is normal size, 1 is a close-up.
  const at = { aside: 0, zoom: 0 };

  function place({ width, height, cropped }: Picture, aside: number, zoom: number): Rect {
    const ratio = width / height;
    let r;
    if (preview) r = { x: W * 0.08, y: H * 0.07, w: W * 0.84, h: H * (cropped ? 0.93 : 0.86) };
    else if (W <= 760) {
      const free = H - pose.panel - 76;
      r = { x: W * 0.03, y: 76, w: W * 0.94, h: cropped ? free + 30 : free - 14 };
    } else {
      const a = cropped ? [0.18, 0.08, 0.64, 0.92] : [0.2, 0.11, 0.6, 0.76], b = cropped ? [0.405, 0.05, 0.5, 1.14] : [0.425, 0.1, 0.46, 0.78];
      const [x, y, w, h] = a.map((v, i) => mix(v, b[i], aside));
      r = { x: x * W, y: y * H, w: w * W, h: h * H };
    }
    const h = Math.min(r.h, r.w / ratio);
    // A photo cut off at the hips stands on the bottom edge. A whole garment floats in the middle.
    const full = { x: r.x + (r.w - h * ratio) / 2, y: cropped ? r.y + r.h - h : r.y + (r.h - h) / 2, h };
    if (!zoom) return full;
    // Go as close as the picture stays sharp, then let the pointer look around.
    const big = h * clamp((height * 1.3) / (h * devicePixelRatio), 1.5, 2.2), wide = big * ratio;
    const near = {
      x: W / 2 - wide / 2 - eye.x * Math.max(0, wide - W * 0.5) * 0.5,
      y: mix(H * 0.12, H * 0.92 - big, clamp(eye.y * 0.5 + 0.5)),
      h: big,
    };
    return { x: mix(full.x, near.x, zoom), y: mix(full.y, near.y, zoom), h: mix(full.h, near.h, zoom) };
  }

  function layout(moving: boolean) {
    const drift = (1 - at.zoom) * (preview ? 0 : 1);
    for (const { picture, figure, shade } of figures) {
      const ratio = picture.width / picture.height;
      const r = place(picture, at.aside, at.zoom), rest = place(picture, pose.aside ? 1 : 0, pose.closeup ? 1 : 0);
      const x = r.x - eye.x * 7 * drift, y = r.y - eye.y * 4 * drift;
      // At rest the picture has its real size and sits on whole pixels, so it is as sharp as the file.
      const snap = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio;
      const h = snap(rest.h);
      figure.style.width = `${snap(h * ratio)}px`;
      figure.style.height = `${h}px`;
      figure.style.transform = moving ? `translate3d(${x}px, ${y}px, 0) scale(${r.h / h})` : `translate(${snap(x)}px, ${snap(y)}px)`;
      const u = r.h / 150;
      shade.style.width = `${(150 * ratio + 60) * 2}px`;
      shade.style.transform = `translate3d(${x - 30 * u - r.h * 0.1 + eye.x * 16 * drift}px, ${y - 28 * u + eye.y * 9 * drift}px, 0) scale(${u / 2})`;
    }
    for (const { word } of walls) {
      word.style.transform = `translate3d(${eye.x * 14}px, ${eye.y * 7 - at.aside * W * 0.03}px, 0) scale(${1 + at.aside * 0.1 + at.zoom * 0.12})`;
      word.style.opacity = String(1 - at.aside * 0.5);
    }
  }

  function frame(t: number) {
    const dt = Math.min((t - last) / 1000, 0.05);
    last = t;
    let moving = false;
    const follow = <K extends string>(o: Record<K, number>, key: K, to: number, speed: number) => {
      const next = reduce ? to : mix(o[key], to, 1 - Math.exp(-speed * dt));
      o[key] = Math.abs(next - to) < 0.0006 ? to : next;
      if (o[key] !== to) moving = true;
    };
    follow(at, 'aside', pose.aside ? 1 : 0, 6.5);
    follow(at, 'zoom', pose.closeup ? 1 : 0, 6.5);
    follow(eye, 'x', reduce && !pose.closeup ? 0 : aim.x, 5);
    follow(eye, 'y', reduce && !pose.closeup ? 0 : aim.y, 5);
    layout(moving);
    raf = moving ? requestAnimationFrame(frame) : 0;
  }
  function wake() {
    if (raf || gone) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  const paint = (wall: Wall, color: string) => {
    wall.color = color;
    for (const [k, v] of Object.entries(theme(color))) wall.root.style.setProperty(k, v);
  };
  function addWall(color: string) {
    const root = node(back, 'wall'), word = node(root, 'word');
    word.textContent = preview ? '' : 'BLACKROSE';
    word.ariaHidden = 'true';
    const wall = { root, word, color };
    paint(wall, color);
    walls.push(wall);
    return wall;
  }
  function addFigure(look: Look, picture: Picture) {
    const root = node(front, 'plate'), reveal = node(root, 'reveal'), slide = node(reveal, 'slide');
    const shade = node(slide, 'shade', 'img') as HTMLImageElement;
    shade.src = picture.shadow;
    shade.alt = '';
    const figure = node(slide, picture.cropped ? 'figure cropped' : 'figure'), img = node(figure, 'main', 'img') as HTMLImageElement;
    img.src = look.src;
    img.alt = look.alt;
    img.draggable = shade.draggable = false;
    const added: Figure = { root, reveal, slide, shade, figure, picture, leaving: false };
    figures.push(added);
    return added;
  }
  /** Everything underneath is covered now. */
  function settle(figure: Figure, wall: Wall) {
    if (gone || !figures.includes(figure)) return;
    figures.splice(0, figures.indexOf(figure)).forEach((f) => f.root.remove());
    walls.splice(0, walls.indexOf(wall)).forEach((w) => w.root.remove());
  }

  /** Runs liquid over the backdrop and, if given, over the garments a moment later. */
  function flood(shape: Shape, time: number, wall: HTMLElement | null, garment: Figure | null, old: Figure[], done: () => void) {
    const rim = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), line = document.createElementNS(rim.namespaceURI, 'path') as SVGPathElement;
    rim.setAttribute('class', 'rim');
    rim.append(line);
    if (wall) back.append(rim);
    const outside = `M0 0H${W}V${H}H0Z`;
    const stop = pour(time + (garment ? 150 : 0), (ms) => {
      if (wall) {
        const d = shape(clamp(ms / time));
        wall.style.clipPath = `path("${d}")`;
        line.setAttribute('d', d);
        rim.style.opacity = String(1 - clamp(ms / time) ** 2);
      }
      if (garment) {
        garment.reveal.style.clipPath = `path("${shape(clamp((ms - 110) / time))}")`;
        // The old colour stays a little longer, so that no gap can open between the two.
        const hole = `path(evenodd, "${outside}${shape(clamp((ms - 150) / time))}")`;
        old.forEach((f) => { f.root.style.clipPath = hole; });
      }
    }, () => {
      running.delete(stop);
      rim.remove();
      if (wall) wall.style.clipPath = '';
      if (garment) garment.reveal.style.clipPath = '';
      done();
    });
    running.add(stop);
  }

  async function show(look: Look | null, move: Move = { kind: 'turn', dir: 1 }) {
    const mine = ++turn;
    if (!look) {
      [...figures, ...walls].forEach((p) => p.root.remove());
      figures = [];
      walls = [];
      now = '';
      return;
    }
    const picture = await prepare(look.src).catch(() => null);
    if (!picture || mine !== turn || gone || now === look.src + look.wall) return;
    const topWall = walls[walls.length - 1], before = figures[figures.length - 1];
    // Only the backdrop was edited, as in the admin colour picker.
    if (preview && now.startsWith(look.src) && topWall) {
      now = look.src + look.wall;
      return paint(topWall, look.wall);
    }
    now = look.src + look.wall;
    const wall = topWall?.color === look.wall ? topWall : addWall(look.wall), figure = addFigure(look, picture), old = figures.filter((f) => f !== figure && !f.leaving);
    old.forEach((f) => { f.leaving = true; });
    layout(true);
    wake();
    const done = () => settle(figure, wall), fresh = wall === topWall ? null : wall.root;
    // The text changes colour when the paint gets to it, not before.
    const tell = (ms: number) => setTimeout(() => { if (!gone && mine === turn) onChange?.(look); }, ms);

    if (!before || reduce) {
      onChange?.(look);
      const fade = { duration: before ? 200 : 500 };
      fresh?.animate({ opacity: [0, 1] }, fade);
      figure.root.animate({ opacity: [0, 1] }, fade).finished.then(done, () => {});
      return;
    }
    if (move.kind === 'color') {
      const box = host.getBoundingClientRect();
      flood(blob(move.x - box.left, move.y - box.top, W, H), 1050, fresh, figure, old, done);
      // The garment gives slightly under the paint. All layers do it together, so they stay aligned.
      front.animate({ transform: ['none', 'scale(.982)', 'none'] }, { duration: 1000, easing: 'cubic-bezier(.35, 0, .2, 1)' });
      tell(180);
      return;
    }
    if (move.kind === 'piece') {
      // The hub of the wheel is far away to the left, so a piece tips as it comes and goes.
      const r = place(picture, pose.aside ? 1 : 0, 0), radius = Math.max(H, W * 0.55) * 2.3;
      const hub = `${r.x + (r.h * picture.width) / picture.height / 2 - radius}px ${H * 0.5}px`;
      // Far enough for both the old and the new piece to be completely out of sight.
      const travel = Math.max(...figures.map((f) => place(f.picture, pose.aside ? 1 : 0, 0)).map((q) => q.y + q.h)) * 1.12;
      const step = (Math.asin(clamp(travel / radius)) * 180) / Math.PI;
      const time = 1150, easing = 'cubic-bezier(.62, 0, .1, 1)';
      figures.forEach((f) => {
        if (f === figure) return;
        // A piece that is still arriving leaves from where it is.
        const m = new DOMMatrix(getComputedStyle(f.slide).transform), angle = (Math.atan2(m.b, m.a) * 180) / Math.PI;
        f.slide.getAnimations().forEach((a) => a.cancel());
        f.slide.style.transformOrigin = hub;
        f.slide.animate({ transform: [`rotate(${angle}deg)`, `rotate(${-move.dir * step}deg)`] }, { duration: time * 0.9, easing, fill: 'forwards' });
      });
      figure.slide.style.transformOrigin = hub;
      // It swings a touch too far and then hangs still.
      figure.slide.animate([
        { transform: `rotate(${move.dir * step}deg)`, easing },
        { transform: `rotate(${-move.dir * 0.55}deg)`, offset: 0.7, easing: 'cubic-bezier(.4, 0, .3, 1)' },
        { transform: 'rotate(0deg)' },
      ], { duration: time * 1.42 }).finished.then(done, () => {});
      if (fresh) flood(wave(move.dir, W, H), 950, fresh, null, [], () => {});
      tell(fresh ? 380 : 0);
      return;
    }
    const open = slashes(move.dir, 'open'), closed = slashes(move.dir, 'closed'), time = 1000, ease = 'cubic-bezier(.55, 0, .25, 1)';
    setMask(figure.reveal, open);
    if (fresh) setMask(fresh, open);
    const shine = node(front, 'shine');
    setMask(shine, slashes(move.dir, 'edge'));
    const run = (el: HTMLElement) => el.animate({ '--p': [0, 1] } as PropertyIndexedKeyframes, { duration: time, easing: ease, fill: 'forwards' });
    for (const f of old) {
      setMask(f.root, closed);
      run(f.root);
      f.slide.animate({ transform: ['none', `translate3d(${move.dir * 4}vw, 0, 0)`] }, { duration: time, easing: 'cubic-bezier(.5, 0, .2, 1)', fill: 'forwards' });
    }
    figure.slide.animate({ transform: [`translate3d(${-move.dir * 7}vw, 0, 0) scale(1.05)`, 'none'] }, { duration: time + 250, easing: 'cubic-bezier(.16, 1, .3, 1)' });
    if (fresh) run(fresh);
    run(shine);
    tell(0);
    run(figure.reveal).finished.then(() => {
      shine.remove();
      setMask(figure.reveal, 'none');
      if (fresh) setMask(fresh, 'none');
      done();
    }, () => {});
  }

  const size = new ResizeObserver(() => {
    W = host.clientWidth || 1;
    H = host.clientHeight || 1;
    layout(false);
    wake();
  });
  size.observe(host);

  return {
    show,
    preload: (src: string) => prepare(src).then(() => true, () => false),
    setPose(next: Partial<Pose>) {
      // A close-up opens on the chest, wherever the button was.
      if (next.closeup && !pose.closeup) Object.assign(aim, { x: 0, y: -0.5 });
      pose = { ...pose, ...next };
      wake();
    },
    /** Pointer position from -1 to 1. Shifts the layers a little, or looks around in a close-up. */
    look(x: number, y: number) {
      aim.x = clamp(x, -1, 1);
      aim.y = clamp(y, -1, 1);
      wake();
    },
    get eye() { return { ...aim }; },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      running.forEach((stop) => stop());
      size.disconnect();
      host.replaceChildren();
    },
  };
}
