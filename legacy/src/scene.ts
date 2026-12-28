import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildMannequin, type Painted } from './mannequin';
import { COLORS, type ColorId } from './data';
import { LOGO } from './logo';

export type View = 'front' | 'back' | 'detail' | 'spin' | '';
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

export function createScene(canvas: HTMLCanvasElement, onStage: (s: number) => void, onDrag: () => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  // Studio reflections, so the glossy mannequin and fabric catch soft highlights.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.5;
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x222222, 0.5));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(4, 5, 4.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -5 });
  const rim = new THREE.DirectionalLight(0xffffff, 1.8);
  rim.position.set(-4, 3, -2);
  scene.add(key, rim);
  const shade = new THREE.ShadowMaterial({ opacity: 0.38 });
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(30, 16), shade);
  wall.position.set(0, 3, -1.5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 10), shade);
  floor.rotation.x = -Math.PI / 2;
  wall.receiveShadow = floor.receiveShadow = true;
  scene.add(wall, floor);

  const figure = new THREE.Group();
  scene.add(figure);
  const painted: Painted[] = [];
  let ready: () => void = () => {};
  const loaded = new Promise<void>((r) => (ready = r));
  const looks = buildMannequin(figure, new THREE.TextureLoader().load(LOGO, () => ready()), painted);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.006, 8, 100), new THREE.MeshBasicMaterial());
  ring.rotation.x = Math.PI / 2;
  scene.add(ring);

  let view: View = 'front', yaw = 0, goal = 0, zoom = 0, drag: number | null = null;
  let s = 0, mouse = 0, raf = 0, last = performance.now(), W = 1, H = 1;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const off = new AbortController();
  const on = <K extends keyof WindowEventMap>(t: K, f: (e: WindowEventMap[K]) => void) => addEventListener(t, f, { signal: off.signal });
  on('pointerdown', (e) => { if (!(e.target as Element).closest('button')) drag = e.clientX; });
  on('pointermove', (e) => {
    mouse = e.pointerType === 'mouse' ? e.clientX / W - 0.5 : 0;
    if (drag === null || Math.abs(e.clientX - drag) < 6) return;
    goal += (e.clientX - drag) * 0.01;
    drag = e.clientX;
    view = '';
    onDrag();
  });
  on('pointerup', () => (drag = null));
  on('pointercancel', () => (drag = null));
  const size = () => { W = innerWidth; H = innerHeight; renderer.setSize(W, H); };
  on('resize', size);
  size();

  function dress(n: number) {
    looks.forEach((l, i) => { l.g.visible = i === n; l.cut.lo.value = -10; l.cut.hi.value = 10; });
  }

  // Renders one small picture of every outfit for the selector at the bottom.
  function thumbnails() {
    renderer.setSize(160, 160, false);
    cam.clearViewOffset();
    cam.aspect = 1;
    cam.updateProjectionMatrix();
    cam.position.set(0, 2.3, 4.6);
    cam.lookAt(0, 2.3, 0);
    const angle = figure.rotation.y;
    figure.rotation.y = 0.35;
    ring.visible = false;
    const urls = looks.map((_, i) => { dress(i); renderer.render(scene, cam); return canvas.toDataURL(); });
    figure.rotation.y = angle;
    size();
    return urls;
  }

  function frame(t: number) {
    const dt = Math.min((t - last) / 1000, 0.05);
    last = t;
    const k = reduce ? 1 : 1 - Math.exp(-7 * dt);
    const max = document.documentElement.scrollHeight - innerHeight || 1;
    s += (clamp((scrollY / max) * looks.length, 0, looks.length) - s) * k;
    // Stage 0 is the full figure. Stages 1 to 4 are the close-ups of each outfit.
    const p = clamp(s - 1, 0, looks.length - 1);
    const i = Math.min(Math.floor(p), looks.length - 2);
    const f = smooth(clamp((p - i - 0.2) / 0.6));
    const y = 3.95 - f * 4.25;
    looks.forEach((l, n) => {
      const old = n === i && f < 1, next = n === i + 1 && f > 0;
      l.g.visible = old || next;
      l.cut.lo.value = next ? y : -10;
      l.cut.hi.value = old ? y : 10;
    });
    ring.visible = f > 0 && f < 1;
    ring.position.y = y;
    onStage(s < 0.5 ? 0 : 1 + Math.round(p));

    if (view === 'spin') goal += dt * 0.8;
    yaw += (goal + mouse * 0.3 - yaw) * k;
    figure.rotation.y = yaw;
    figure.scale.y = reduce ? 1 : 1 + Math.sin(t * 0.0016) * 0.003;
    zoom += ((view === 'detail' ? 1 : 0) - zoom) * k;
    // Pull back while the outfit is changing so the whole swap stays visible.
    const close = smooth(clamp(s)) * (1 - 0.7 * Math.sin(Math.PI * f));
    const phone = W <= 760;
    const tan = Math.tan((cam.fov * Math.PI) / 360);
    cam.aspect = W / H;
    let dist = Math.max(4.1 / (2 * tan), 1.9 / (2 * tan * cam.aspect)) * (phone ? 1.25 : 1.05);
    dist *= 1 - Math.max(close * 0.42, zoom * 0.58);
    const ty = 1.75 + Math.max(close * 0.8, zoom * 0.75);
    cam.setViewOffset(W, H, phone ? 0 : -W * 0.2 * close, phone ? H * 0.08 : 0, W, H);
    cam.position.set(0, ty, dist);
    cam.lookAt(0, ty, 0);
    renderer.render(scene, cam);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    loaded,
    setColor(id: ColorId) {
      painted.forEach(([m, role]) => m.color.set(COLORS[id][role]));
      (ring.material as THREE.MeshBasicMaterial).color.set(COLORS[id].ink);
      return thumbnails();
    },
    setView(v: View) {
      view = v;
      if (v !== 'spin') goal = (v === 'back' ? Math.PI : 0) + Math.round((yaw - (v === 'back' ? Math.PI : 0)) / (Math.PI * 2)) * Math.PI * 2;
    },
    dispose() { cancelAnimationFrame(raf); off.abort(); pmrem.dispose(); renderer.dispose(); },
  };
}