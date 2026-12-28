import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { createScene, type View } from './scene';
import { COLORS, LOOKS, type ColorId } from './data';
import { LOGO } from './logo';
import Photo from './Photo';
import front from './assets/jacket-front.webp';
import './styles.css';

const VIEWS: [View, string][] = [['front', 'Front'], ['back', 'Back'], ['detail', 'Detail'], ['spin', '3D 360°']];
type Wipe = { x: number; y: number; from: string; id: number };

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const api = useRef<ReturnType<typeof createScene> | null>(null);
  const [stage, setStage] = useState(0);
  const [color, setColor] = useState<ColorId>('black');
  const [view, setView] = useState<View>('front');
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [wipe, setWipe] = useState<Wipe | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    try {
      api.current = createScene(canvas.current!, setStage, () => setView(''));
    } catch {
      setError(true);
    }
    return () => api.current?.dispose();
  }, []);

  useEffect(() => {
    const scene = api.current;
    if (!scene) return;
    setThumbs(scene.setColor(color));
    // The logo texture loads a moment later, so redraw the thumbnails then.
    let live = true;
    scene.loaded.then(() => live && setThumbs(scene.setColor(color)));
    return () => { live = false; };
  }, [color]);

  const pickColor = (id: ColorId, e: MouseEvent) => {
    if (id === color) return;
    setWipe({ x: e.clientX, y: e.clientY, from: COLORS[color].wall, id: Date.now() });
    setColor(id);
  };
  const pickView = (v: View) => {
    const next = v === 'spin' && view === 'spin' ? 'front' : v;
    setView(next);
    api.current?.setView(next);
  };
  const goTo = (n: number) => {
    const max = document.documentElement.scrollHeight - innerHeight;
    scrollTo({ top: (n / LOOKS.length) * max, behavior: 'smooth' });
  };

  const c = COLORS[color];
  const look = LOOKS[Math.max(stage - 1, 0)];
  // The real render covers the Tech Jacket. Dragging or 360° switches to the 3D model.
  const photo = stage <= 1 && view !== 'spin' && view !== '';
  const theme = { '--wall': c.wall, '--word': c.word, '--ink': c.ink } as CSSProperties;

  return (
    <div style={theme}>
      <div className="fixed backdrop">
        <div className={stage ? 'word away' : 'word'}>BLACKROSE</div>
      </div>
      <canvas ref={canvas} style={{ opacity: photo ? 0 : 1 }} />
      <Photo show={photo} turned={view === 'back'} close={stage === 1} detail={view === 'detail'} color={color} />
      {Array.from({ length: LOOKS.length + 1 }, (_, i) => <section key={i} />)}

      <div className="fixed ui">
        <header><img src={LOGO} alt="" /><span>BLACKROSE</span></header>
        <p className={stage ? 'tagline hide' : 'tagline'}>Stay strong. Keep going.</p>

        {stage > 0 && (
          <div className="story" key={stage}>
            <h1>{look.headline.map((line) => <span key={line}>{line}</span>)}</h1>
            <p>{look.desc}</p>
          </div>
        )}
        {error && <p className="error">The 3D view could not start. Turn on WebGL and reload.</p>}

        <div className="colors" role="group" aria-label="Colour">
          {(Object.keys(COLORS) as ColorId[]).map((id) => (
            <button key={id} aria-pressed={id === color} onClick={(e) => pickColor(id, e)}>
              {COLORS[id].label}<i style={{ background: COLORS[id].wall }} />
            </button>
          ))}
        </div>

        <nav aria-label="Outfits">
          {LOOKS.map((l, i) => (
            <button key={l.name} aria-current={i === Math.max(stage - 1, 0)} onClick={() => goTo(i + 1)}>
              {(i === 0 || thumbs[i]) && <img className={i === 0 ? 'shot' : ''} src={i === 0 ? front : thumbs[i]} alt="" />}
              <span>{l.name}</span>
            </button>
          ))}
        </nav>

        <div className="views">
          {VIEWS.map(([v, label]) => (
            <button key={v} aria-pressed={v === view} onClick={() => pickView(v)}>{label}</button>
          ))}
        </div>
      </div>

      {wipe && (
        <div className="wipe" key={wipe.id} aria-hidden>
          {Array.from({ length: 160 }, (_, i) => {
            const x = ((i % 16) + 0.5) * (innerWidth / 16);
            const y = (Math.floor(i / 16) + 0.5) * (innerHeight / 10);
            const delay = Math.hypot(x - wipe.x, y - wipe.y) * 0.45 + (i * 37) % 90;
            return <i key={i} style={{ background: wipe.from, animationDelay: `${delay}ms` }} />;
          })}
        </div>
      )}
    </div>
  );
}