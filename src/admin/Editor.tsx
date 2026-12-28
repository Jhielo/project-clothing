import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { theme } from '../color';
import { createShow, type Show } from '../show';
import type { Product, Variant } from '../types';
import Cutout from './Cutout';
import { crop, findPair, hasTransparency, load, mainColor, reframe, SHEET_SIDE, splitSheet, suggestName, suggestWall, toBlob, trim, type Frame } from './image';
import Sheet, { type Boxes, type Side } from './Sheet';
import { call, frontAndBack, imagesIn, nameFrom } from './shared';

/** A colour being edited. New pictures live in the browser until the piece is saved. */
type Draft = Variant & { id: number; blobs: Partial<Record<Side, Blob>>; originals: Partial<Record<Side, Original>> };
/** The picture before its background was removed, so the cut-out can be adjusted later. */
type Original = { source: HTMLCanvasElement; frame?: Frame };
type Task = Original & { variant: number; side: Side; sheet?: HTMLCanvasElement };
type SheetTask = { source: HTMLCanvasElement; variant: number; side?: Side; boxes: Boxes };
type Props = { product: Product | null; files: File[]; onClose: () => void; onSaved: (p: Product) => void; onSignedOut: () => void };

let nextId = 1;
const blank = (): Draft => ({ id: nextId++, name: '', wall: '#303238', front: '', back: '', blobs: {}, originals: {} });
const SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL'];

export default function Editor({ product, files, onClose, onSaved, onSignedOut }: Props) {
  const [form, setForm] = useState(() => ({
    name: product?.name ?? '', headline: product?.headline ?? '', desc: product?.desc ?? '', price: product?.price ?? '',
    sizes: (product?.sizes ?? []).join(', '), link: product?.link ?? '', visible: product?.visible ?? true,
  }));
  const [variants, setVariants] = useState<Draft[]>(() => (product ? product.variants.map((v) => ({ ...blank(), ...v })) : [blank()]));
  const [active, setActive] = useState(variants[0].id);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [sheet, setSheet] = useState<SheetTask | null>(null);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(files.length > 0);
  const [leaving, setLeaving] = useState(false);
  const started = useRef(false);
  const urls = useRef<string[]>([]);
  /** Pictures already on the server, so pressing Save again after an error does not send them twice. */
  const sent = useRef(new Map<Blob, string>());

  const current = variants.find((v) => v.id === active) ?? variants[0];
  const change = (id: number, patch: Partial<Draft>) => {
    setDirty(true);
    setVariants((all) => all.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  };
  const set = (patch: Partial<typeof form>) => {
    setDirty(true);
    setForm((f) => ({ ...f, ...patch }));
  };
  const link = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    urls.current.push(url);
    return url;
  };

  /** Stores a finished cut-out and fills in what can be guessed from it. */
  const accept = async (cut: HTMLCanvasElement, id: number, side: Side, original: Original) => {
    const final = original.frame ? trim(reframe(cut, original.frame), true) : trim(cut);
    const blob = await toBlob(final);
    const url = link(blob);
    const color = mainColor(final);
    setDirty(true);
    setVariants((all) => all.map((v) => {
      if (v.id !== id) return v;
      const fresh = side === 'front' && !v.front;
      return {
        ...v, [side]: url,
        blobs: { ...v.blobs, [side]: blob },
        originals: { ...v.originals, [side]: original },
        name: v.name || (fresh ? suggestName(color) : ''),
        wall: fresh ? suggestWall(color) : v.wall,
      };
    }));
  };

  /** Transparent pictures are ready to use. Others go through the cut-out window. */
  const queue = async (list: Task[]) => {
    for (const task of list) {
      const original = { source: task.source, frame: task.frame };
      if (hasTransparency(task.source)) await accept(task.source, task.variant, task.side, original);
      else setTasks((t) => [...t, task]);
    }
  };
  const whole = (big: HTMLCanvasElement) => crop(big, { x: 0, y: 0, w: big.width, h: big.height });

  const take = async (list: File[], id: number, side?: Side) => {
    setError('');
    setWorking('Preparing picture…');
    try {
      if (!side && list.length > 1) {
        const [front, back] = frontAndBack(list);
        await queue([{ source: await load(front), variant: id, side: 'front' }, { source: await load(back), variant: id, side: 'back' }]);
      } else {
        const big = await load(list[0], SHEET_SIDE);
        const pair = findPair(big);
        if (pair) setSheet({ source: big, variant: id, side, boxes: side ? { [side]: pair[side === 'front' ? 0 : 1] } : { front: pair[0], back: pair[1] } });
        else await queue([{ source: whole(big), variant: id, side: side ?? 'front', sheet: side ? undefined : big }]);
      }
      // Only once the pictures have opened, so a broken file leaves no name behind.
      const guess = nameFrom(list[0]);
      if (guess) setForm((f) => (f.name ? f : { ...f, name: guess }));
    } catch (e) {
      setError((e as Error).message);
    }
    setWorking('');
  };
  const split = async (boxes: Boxes) => {
    const { source, variant } = sheet!;
    setSheet(null);
    try {
      await queue(splitSheet(source, boxes).map((part) => ({ ...part, variant })));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  useEffect(() => {
    if (started.current || !files.length) return;
    started.current = true;
    take(files, variants[0].id);
  });
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  const adjust = async (side: Side) => {
    setError('');
    try {
      let original = current.originals[side];
      if (!original) {
        const source = await load(current[side]);
        original = { source, frame: { top: 0, height: source.height } };
      }
      setTasks([{ ...original, variant: current.id, side }]);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const save = async () => {
    setError('');
    if (!form.name.trim()) return setError('Give this piece a name.');
    const missing = variants.find((v) => !v.front);
    if (missing) {
      setActive(missing.id);
      return setError(variants.length > 1 ? `Add a front picture for ${missing.name || 'the new colour'}, or remove that colour.` : 'Add a front picture first.');
    }
    const names = variants.map((v) => v.name.trim().toLowerCase());
    if (new Set(names).size < names.length) return setError('Two colours have the same name. Give each its own.');
    setWorking('Saving…');
    try {
      const ready: Variant[] = [];
      for (const v of variants) {
        const urlOf = async (side: Side) => {
          const blob = v.blobs[side];
          if (!blob || !v[side]) return v[side];
          if (!sent.current.has(blob)) sent.current.set(blob, (await call<{ url: string }>('POST', 'uploads', blob)).url);
          return sent.current.get(blob)!;
        };
        ready.push({ name: v.name, wall: v.wall, front: await urlOf('front'), back: await urlOf('back') });
      }
      const body = { ...form, sizes: form.sizes.split(/[,\s]+/).filter(Boolean), variants: ready };
      const saved = await call<Product>(product ? 'PUT' : 'POST', product ? `products/${product.id}` : 'products', body);
      urls.current.forEach((u) => URL.revokeObjectURL(u));
      onSaved(saved);
    } catch (e) {
      const failure = e as Error & { status?: number };
      if (failure.status === 401 && !dirty) return onSignedOut();
      setError(failure.status === 401 ? 'You were signed out. Sign in again in another tab, then press Save here.' : failure.message);
      setWorking('');
    }
  };

  const sizes = form.sizes.split(/[,\s]+/).filter(Boolean);
  const task = tasks[0];
  return (
    <div className="admin editor">
      <header className="top">
        <button className="btn quiet" onClick={() => (dirty ? setLeaving(true) : onClose())}>← Clothes</button>
        <h1>{product ? product.name : 'New piece'}</h1>
        <span className="grow" />
        <label className="switch"><input type="checkbox" checked={form.visible} onChange={(e) => set({ visible: e.target.checked })} /><span>{form.visible ? 'On site' : 'Hidden'}</span></label>
        <button className="btn main" disabled={Boolean(working)} onClick={save}>{working || 'Save'}</button>
      </header>
      {error && <p className="note bad" role="alert">{error}</p>}

      <div className="split">
        <Preview variant={current} />

        <div className="fields">
          <section>
            <h2>Colours</h2>
            <div className="tabs">
              {variants.map((v) => (
                <button key={v.id} aria-pressed={v === current} onClick={() => setActive(v.id)}><i style={{ background: v.wall }} />{v.name || 'New colour'}</button>
              ))}
              <button disabled={variants.length >= 12 || variants.some((v) => !v.front)} onClick={() => {
                const draft = blank();
                setDirty(true);
                setVariants([...variants, draft]);
                setActive(draft.id);
              }}>+ Add colour</button>
            </div>
            {!current.front && !current.back ? (
              <Both key={current.id} onFiles={(f) => take(f, current.id)} onTooMany={() => setError('Use two pictures at most: the front and the back.')} />
            ) : (
            <div className="slots">
              {(['front', 'back'] as const).map((side) => (
                <Slot key={`${current.id}${side}`} side={side} url={current[side]} wall={current.wall}
                  onFiles={(f) => take(f, current.id, side)}
                  onAdjust={() => adjust(side)}
                  onRemove={() => change(current.id, { [side]: '', blobs: { ...current.blobs, [side]: undefined }, originals: { ...current.originals, [side]: undefined } })} />
              ))}
            </div>
            )}
            {current.front && <ReplaceBoth onFiles={(f) => take(f, current.id)} />}
            <p className="hint">With a back picture, visitors can turn the piece around.</p>
            <div className="pair">
              <label>Colour name<input value={current.name} maxLength={30} onChange={(e) => change(current.id, { name: e.target.value })} /></label>
              <label>Backdrop<input type="color" value={current.wall} onChange={(e) => change(current.id, { wall: e.target.value })} /></label>
            </div>
            {variants.length > 1 && (
              <button className="btn quiet slim" onClick={() => {
                setDirty(true);
                const rest = variants.filter((v) => v !== current);
                setVariants(rest);
                setActive(rest[0].id);
              }}>Remove {current.name || 'this colour'}</button>
            )}
          </section>

          <section>
            <h2>Details</h2>
            <label>Name<input value={form.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} /></label>
            <label><span>Headline <em>optional</em></span><textarea rows={2} maxLength={80} placeholder={'Built for\nthe storm'} value={form.headline} onChange={(e) => set({ headline: e.target.value })} /></label>
            <label><span>Description <em>optional</em></span><textarea rows={3} maxLength={600} value={form.desc} onChange={(e) => set({ desc: e.target.value })} /></label>
            <label><span>Price <em>optional</em></span><input value={form.price} maxLength={30} placeholder="Shown exactly as you type it" onChange={(e) => set({ price: e.target.value })} /></label>
            <fieldset>
              <legend>Sizes <em>optional</em></legend>
              <div className="tabs">
                {SIZES.map((s) => (
                  <button key={s} aria-pressed={sizes.includes(s)} onClick={() => {
                    const next = sizes.includes(s) ? sizes.filter((x) => x !== s) : [...sizes, s];
                    const known = SIZES.filter((x) => next.includes(x));
                    set({ sizes: [...known, ...next.filter((x) => !SIZES.includes(x))].join(', ') });
                  }}>{s}</button>
                ))}
              </div>
              <input aria-label="All sizes, separated by commas" placeholder="Or type your own, such as 28, 30, 32" value={form.sizes} onChange={(e) => set({ sizes: e.target.value })} />
            </fieldset>
            <label><span>Order link <em>optional</em></span><input type="url" value={form.link} placeholder="https://" onChange={(e) => set({ link: e.target.value })} /></label>
            <p className="hint">Your shop page, Messenger or Instagram. It adds an “Order this piece” button.</p>
          </section>
        </div>
      </div>

      {task && (
        <Cutout key={`${task.variant}${task.side}`} source={task.source} title={`Cut out the ${task.side}`}
          onSplit={task.sheet && (() => {
            const { width: w, height: h } = task.sheet!;
            setSheet({ source: task.sheet!, variant: task.variant, boxes: { front: { x: 0, y: 0, w: w / 2, h }, back: { x: w / 2, y: 0, w: w / 2, h } } });
            setTasks(tasks.slice(1));
          })}
          onCancel={() => setTasks(tasks.slice(1))}
          onDone={async (cut) => {
            try {
              await accept(cut, task.variant, task.side, { source: task.source, frame: task.frame });
            } catch (e) {
              setError((e as Error).message);
            }
            setTasks((t) => t.slice(1));
          }} />
      )}
      {sheet && (
        <Sheet source={sheet.source} start={sheet.boxes} onDone={split} onCancel={() => setSheet(null)}
          onWhole={() => {
            setSheet(null);
            queue([{ source: whole(sheet.source), variant: sheet.variant, side: sheet.side ?? 'front' }]).catch((e: Error) => setError(e.message));
          }} />
      )}
      {leaving && (
        <dialog className="ask" ref={(d) => { if (d && !d.open) d.showModal(); }} onCancel={() => setLeaving(false)} aria-labelledby="leave-title">
          <h2 id="leave-title">Leave without saving?</h2>
          <p>Your changes to this piece will be lost.</p>
          <div className="row">
            <span className="grow" />
            <button className="btn quiet" onClick={() => setLeaving(false)}>Keep editing</button>
            <button className="btn danger" onClick={onClose}>Leave</button>
          </div>
        </dialog>
      )}
    </div>
  );
}

/** The same display as the site, so what you see is what visitors get. */
function Preview({ variant }: { variant: Draft }) {
  const host = useRef<HTMLDivElement>(null);
  const show = useRef<Show | null>(null);
  const [side, setSide] = useState<Side>('front');
  const { front, back, wall, name } = variant;
  const src = (side === 'back' && back) || front;

  useEffect(() => {
    show.current = createShow(host.current!, { preview: true });
    return () => {
      show.current?.dispose();
      show.current = null;
    };
  }, []);
  useEffect(() => {
    show.current?.show(src ? { src, wall, alt: `${name} ${side}` } : null, { kind: 'turn', dir: side === 'back' ? 1 : -1 });
    // The name only labels the picture. Typing in it must not replay the change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, wall, side]);

  return (
    <div className="preview" style={theme(wall) as CSSProperties}>
      <div className="show" ref={host} />
      {!front ? <p>Add a front picture to see it here.</p> : back && (
        <div className="tabs">
          <button aria-pressed={side === 'front'} onClick={() => setSide('front')}>Front</button>
          <button aria-pressed={side === 'back'} onClick={() => setSide('back')}>Back</button>
        </div>
      )}
    </div>
  );
}

type SlotProps = { side: Side; url: string; wall: string; onFiles: (f: File[]) => void; onAdjust: () => void; onRemove: () => void };
function Slot({ side, url, wall, onFiles, onAdjust, onRemove }: SlotProps) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const label = side === 'front' ? 'Front' : 'Back';
  return (
    <div className="slot">
      <button
        className={over ? 'drop over' : 'drop'}
        style={url ? { background: wall } : undefined}
        aria-label={url ? `Replace the ${side} picture` : `Add a ${side} picture`}
        onClick={() => picker.current!.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const files = imagesIn(e.dataTransfer.files);
          if (files.length) onFiles(files);
        }}
      >
        {url ? <img src={url} alt={label} /> : <><strong>{label}</strong><span>{side === 'front' ? 'Drop or choose' : 'Optional'}</span></>}
      </button>
      {url && (
        <div className="row">
          <button className="btn quiet slim" onClick={() => picker.current!.click()}>Replace</button>
          <button className="btn quiet slim" onClick={onAdjust}>Cut out</button>
          {side === 'back' && <button className="btn quiet slim" onClick={onRemove}>Remove</button>}
        </div>
      )}
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden
        onChange={(e) => { const f = imagesIn(e.target.files); e.target.value = ''; if (f.length) onFiles(f); }} />
    </div>
  );
}

function ReplaceBoth({ onFiles }: { onFiles: (f: File[]) => void }) {
  const picker = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="btn quiet slim" onClick={() => picker.current!.click()}>Replace front and back together</button>
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
        onChange={(e) => { const f = imagesIn(e.target.files).slice(0, 2); e.target.value = ''; if (f.length) onFiles(f); }} />
    </>
  );
}

/** Takes all pictures of one colour at once: two files, or one that shows both sides. */
function Both({ onFiles, onTooMany }: { onFiles: (f: File[]) => void; onTooMany: () => void }) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const add = (list: FileList | null) => {
    const files = imagesIn(list);
    if (files.length > 2) onTooMany();
    else if (files.length) onFiles(files);
  };
  return (
    <>
      <button className={over ? 'drop over' : 'drop'} onClick={() => picker.current!.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}>
        <strong>Add this colour's pictures</strong>
        <span>Front and back as two files, or one picture that shows both.</span>
      </button>
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
        onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
    </>
  );
}
