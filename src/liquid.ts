/** The outline of the liquid, as an SVG path, for a progress from 0 (nothing) to 1 (everything is covered). */
export type Shape = (progress: number) => string;

const TAU = Math.PI * 2;
/** Slow in, fast through the middle, long soft landing. */
const ease = (u: number) => (u < 0.35 ? 0.5 * (u / 0.35) ** 2.2 : 1 - 0.5 * ((1 - u) / 0.65) ** 2.6);
const point = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** Joins points with a smooth curve that runs through the middle of each edge. */
function smooth(points: [number, number][]) {
  let d = '';
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    d += `Q${point(ax, ay)} ${point((ax + bx) / 2, (ay + by) / 2)}`;
  }
  return d;
}

/** Paint that spreads from a point, with uneven, rolling edges. */
export function blob(x: number, y: number, w: number, h: number): Shape {
  const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) * 1.3, a = Math.random() * TAU, b = Math.random() * TAU, c = Math.random() * TAU;
  return (u) => {
    if (u <= 0) return 'M0 0Z';
    const r = ease(u) * reach, points: [number, number][] = [];
    for (let i = 0; i <= 56; i++) {
      const t = ((i % 56) / 56) * TAU;
      const roll = Math.sin(2 * t + a + u * 2.6) * 0.075 + Math.sin(3 * t + b - u * 3.4) * 0.06 + Math.sin(5 * t + c + u * 4.5) * 0.032;
      points.push([x + Math.cos(t) * r * (1 + roll), y + Math.sin(t) * r * (1 + roll)]);
    }
    points.push(points[1]);
    const [p, q] = points;
    return `M${point((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)}${smooth(points.slice(1))}Z`;
  };
}

/** A tide that rises from the bottom (1) or falls from the top (-1). */
export function wave(dir: 1 | -1, w: number, h: number): Shape {
  const swell = Math.min(h * 0.09, 80), a = Math.random() * TAU, b = Math.random() * TAU;
  return (u) => {
    const travel = ease(u) * (h + swell * 4) - swell * 2, points: [number, number][] = [];
    for (let i = -1; i <= 15; i++) {
      const s = i / 14;
      const roll = Math.sin(s * 5.2 + a + u * 5) * 0.7 + Math.sin(s * 9.5 + b - u * 6) * 0.3;
      const edge = travel + roll * swell;
      points.push([s * w, dir > 0 ? h - edge : edge]);
    }
    const end = dir > 0 ? h + swell * 3 : -swell * 3;
    return `M${point(-w * 0.1, end)}L${point(...points[0])}${smooth(points)}L${point(w * 1.1, points[points.length - 1][1])}L${point(w * 1.1, end)}Z`;
  };
}

/** Calls `draw` with the elapsed milliseconds on every frame until `time` has passed. Returns a way to stop early. */
export function pour(time: number, draw: (ms: number) => void, done: () => void) {
  let start = 0, raf = requestAnimationFrame(function frame(t) {
    start ||= t;
    if (t - start >= time) return done();
    draw(t - start);
    raf = requestAnimationFrame(frame);
  });
  draw(0);
  return () => cancelAnimationFrame(raf);
}
