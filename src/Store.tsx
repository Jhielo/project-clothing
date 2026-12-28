import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { theme } from './color';
import { createShow, type Move, type Show } from './show';
import type { Product, Variant } from './types';
import './store.css';

type Side = 'front' | 'back';

export default function Store() {
  const [items, setItems] = useState<Product[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch('/api/catalog')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setItems, () => setFailed(true));
  }, []);

  if (items?.length) return <Exhibition items={items} />;
  const message = failed ? 'The collection could not load. Check your connection and reload.' : items && 'New pieces are on the way.';
  return (
    <main className="empty" style={theme('#303238') as CSSProperties}>
      <div className="word">BLACKROSE</div>
      {message && <p>{message}</p>}
    </main>
  );
}

/** The text of one piece. It travels with the wheel: in from one side while the last one leaves at the other. */
function Story({ item, leaving = false }: { item: Product; leaving?: boolean }) {
  const headline = (item.headline || item.name).split('\n').filter(Boolean);
  const longest = Math.max(...headline.map((l) => l.length));
  return (
    <article className={leaving ? 'story leaving' : 'story'} aria-hidden={leaving}>
      <h2 style={{ '--fit': `${Math.min(7, 62 / longest)}vw` } as CSSProperties}>
        {headline.map((line, i) => <span key={i}><b style={{ '--i': i } as CSSProperties}>{line}</b></span>)}
      </h2>
      {item.desc && <p className="desc">{item.desc}</p>}
      <div className="facts">
        {item.headline && <strong>{item.name}</strong>}
        {item.price && <span>{item.price}</span>}
        {item.sizes.length > 0 && <span>{item.sizes.join('  ')}</span>}
      </div>
      {item.link && <a className="order" href={item.link} target="_blank" rel="noreferrer" tabIndex={leaving ? -1 : undefined}>Order this piece</a>}
    </article>
  );
}

function Exhibition({ items }: { items: Product[] }) {
  const host = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLElement>(null);
  const index = useRef<HTMLDialogElement>(null);
  const api = useRef<Show | null>(null);
  /** How the next picture arrives. */
  const move = useRef<Move>({ kind: 'piece', dir: 1 });
  const [stage, setStage] = useState(0);
  /** The piece whose text is on its way out. */
  const [leaving, setLeaving] = useState<Product | null>(null);
  /** 1 when moving on through the pieces, -1 when moving back. */
  const [dir, setDir] = useState(1);
  /** The last change was a colour, so paint is flowing from the colours to the text. */
  const [pouring, setPouring] = useState(false);
  /** The colour the visitor chose last. It follows them to every piece that comes in it. */
  const [color, setColor] = useState('');
  const [side, setSide] = useState<Side>('front');
  const [closeup, setCloseup] = useState(false);
  /** The backdrop on screen. The text follows it, so both change at the same moment. */
  const [wall, setWall] = useState(items[0].variants[0].wall);

  const pick = useCallback((p: Product) => p.variants.find((v) => v.name === color) ?? p.variants[0], [color]);
  const at = Math.min(Math.max(stage - 1, 0), items.length - 1);
  const item = items[at];
  const variant = pick(item);
  const back = side === 'back' && Boolean(variant.back);
  const src = back ? variant.back : variant.front;

  // Nothing on the page itself scrolls into view, so the jump is instant and the wheel turns straight to the piece.
  const goTo = useCallback((n: number) => scrollTo({ top: n * innerHeight, behavior: 'instant' }), []);
  const turn = useCallback((to: Side) => {
    move.current = { kind: 'turn', dir: to === 'back' ? 1 : -1 };
    setSide(to);
  }, []);

  useEffect(() => {
    api.current = createShow(host.current!, { onChange: (look) => setWall(look.wall) });
    const size = new ResizeObserver(() => api.current?.setPose({ panel: panel.current!.offsetHeight }));
    size.observe(panel.current!);
    return () => {
      size.disconnect();
      api.current?.dispose();
      api.current = null;
    };
  }, []);

  // The scroll position decides which piece is on stage. Stage 0 is the opening, with the first piece.
  useEffect(() => {
    let before = 0;
    const read = () => {
      const next = Math.min(Math.max(Math.round(scrollY / innerHeight), 0), items.length);
      if (next === before) return;
      move.current = { kind: 'piece', dir: next > before ? 1 : -1 };
      setDir(next > before ? 1 : -1);
      setPouring(false);
      setLeaving(before > 0 && next > 0 ? items[before - 1] : null);
      before = next;
      setStage(next);
      setSide('front');
      setCloseup(false);
    };
    // A link such as /#tech-jacket opens that piece.
    const linked = items.findIndex((p) => `#${p.id}` === location.hash);
    if (linked >= 0) goTo(linked + 1);
    read();
    addEventListener('scroll', read, { passive: true });
    return () => removeEventListener('scroll', read);
  }, [items, goTo]);

  const look = useMemo(() => ({ src, wall: variant.wall, alt: `${item.name}, ${variant.name}, ${back ? 'back' : 'front'}` }), [src, variant, item.name, back]);
  useEffect(() => { api.current?.show(look, move.current); }, [look]);
  useEffect(() => api.current?.setPose({ aside: stage > 0, closeup }), [stage, closeup]);

  useEffect(() => {
    const wait = setTimeout(() => setLeaving(null), 600);
    return () => clearTimeout(wait);
  }, [leaving]);

  // Have the likely next pictures ready before they are asked for, but not while something is moving.
  useEffect(() => {
    const next = [variant.back, ...item.variants.map((v) => v.front), ...[items[at + 1], items[at - 1]].map((p) => p && pick(p).front)];
    const wait = setTimeout(() => next.forEach((url) => url && api.current?.preload(url)), 1700);
    return () => clearTimeout(wait);
  }, [variant, item, items, at, pick]);

  useEffect(() => {
    history.replaceState(null, '', stage ? `#${item.id}` : location.pathname);
    const thumb = rail.current?.children[at] as HTMLElement | undefined;
    if (thumb) rail.current!.scrollTo({ left: thumb.offsetLeft - rail.current!.clientWidth / 2 + thumb.offsetWidth / 2, behavior: 'smooth' });
  }, [stage, at, item.id]);

  // The pointer adds depth. A sideways swipe, or the arrow keys, shows the other side.
  const live = useRef({ closeup, side, canTurn: false });
  live.current = { closeup, side, canTurn: Boolean(variant.back) };
  useEffect(() => {
    const off = new AbortController(), signal = off.signal;
    let start: { x: number; y: number; eye: { x: number; y: number } } | null = null;
    const flip = () => { if (live.current.canTurn) turn(live.current.side === 'front' ? 'back' : 'front'); };
    const free = (e: Event) => !(e.target as Element).closest?.('button, a, input, dialog, nav');
    addEventListener('pointerdown', (e) => { if (free(e) && !e.button) start = { x: e.clientX, y: e.clientY, eye: api.current!.eye }; }, { signal });
    addEventListener('pointermove', (e) => {
      if (e.pointerType === 'mouse') {
        if (!live.current.closeup || free(e)) api.current?.look((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      } else if (start && live.current.closeup) api.current?.look(start.eye.x - ((e.clientX - start.x) / innerWidth) * 2.4, start.eye.y - ((e.clientY - start.y) / innerHeight) * 2.4);
    }, { signal });
    addEventListener('pointerup', (e) => {
      if (start && !live.current.closeup && Math.abs(e.clientX - start.x) > 50 && Math.abs(e.clientX - start.x) > Math.abs(e.clientY - start.y) * 1.5) flip();
      start = null;
    }, { signal });
    addEventListener('pointercancel', () => { start = null; }, { signal });
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setCloseup(false);
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !index.current?.open) flip();
    }, { signal });
    return () => off.abort();
  }, [turn]);

  /** The paint pours out of the dot that was pressed. */
  const pickColor = (v: Variant, button: HTMLElement) => {
    if (v === variant) return;
    const dot = button.querySelector('i')!.getBoundingClientRect();
    move.current = { kind: 'color', x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 };
    setPouring(true);
    setColor(v.name);
  };

  return (
    <div className={`store ${stage ? 'aside' : ''} ${closeup ? 'closeup' : ''} ${pouring ? 'pouring' : ''}`} style={{ ...theme(wall), '--dir': dir } as CSSProperties}>
      <div className="fixed show" ref={host} />
      {Array.from({ length: items.length + 1 }, (_, i) => <section key={i} />)}

      <div className="fixed ui">
        <header>
          <button className="brand" onClick={() => goTo(0)}><i className="mark" /><h1>BLACKROSE</h1></button>
          <button className="open" onClick={() => index.current?.showModal()}>All pieces <span>{items.length}</span></button>
        </header>

        <div className="panel" ref={panel}>
          {stage === 0 ? (
            <p className="tagline">Stay strong. Keep going.</p>
          ) : (
            <>
              {leaving && <Story key={`${leaving.id} leaving`} item={leaving} leaving />}
              <Story key={item.id} item={item} />
            </>
          )}

          {item.variants.length > 1 && (
            <div className="colors" role="group" aria-label="Colour">
              {item.variants.map((v) => (
                <button key={v.name} aria-pressed={v === variant} onClick={(e) => pickColor(v, e.currentTarget)} onPointerEnter={() => api.current?.preload(back && v.back ? v.back : v.front)}>
                  <span>{v.name}</span><i style={{ background: v.wall }} />
                </button>
              ))}
            </div>
          )}

          <div className="views" role="group" aria-label="View">
            {variant.back && (
              <>
                <button aria-pressed={!back} onClick={() => turn('front')}>Front</button>
                <button aria-pressed={back} onClick={() => turn('back')} onPointerEnter={() => api.current?.preload(variant.back)}>Back</button>
              </>
            )}
            <button className="zoom" aria-pressed={closeup} onClick={() => setCloseup(!closeup)}>Close up</button>
          </div>

          <nav ref={rail} aria-label="Pieces">
            {items.map((p, i) => (
              <button key={p.id} aria-current={stage > 0 && i === at} onClick={() => goTo(i + 1)}>
                <img src={pick(p).front} alt="" loading="lazy" />
                <span>{p.name}</span>
              </button>
            ))}
          </nav>
        </div>
      </div>

      <dialog ref={index} className="index" aria-label="All pieces" onClick={(e) => e.target === e.currentTarget && index.current?.close()}>
        <button className="close" onClick={() => index.current?.close()}>Close</button>
        <div className="grid">
          {items.map((p, i) => (
            <button key={p.id} onClick={() => { index.current?.close(); goTo(i + 1); }} style={theme(pick(p).wall) as CSSProperties}>
              <img src={pick(p).front} alt="" loading="lazy" />
              <strong>{p.name}</strong>
              {p.price && <span>{p.price}</span>}
            </button>
          ))}
        </div>
      </dialog>
    </div>
  );
}
