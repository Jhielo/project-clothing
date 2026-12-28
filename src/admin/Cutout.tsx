import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { copy, cutOut, hasTransparency } from './image';
import { findClothes } from './shared';

type Props = {
  source: HTMLCanvasElement;
  title: string;
  onDone: (result: HTMLCanvasElement) => void;
  onCancel: () => void;
  /** Offered when the picture may show the front and the back together. */
  onSplit?: () => void;
};

/** Removes the background, then lets the user paint parts back in or away. */
export default function Cutout({ source, title, onDone, onCancel, onSplit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const last = useRef<[number, number] | null>(null);
  const [ready] = useState(() => hasTransparency(source));
  const [status, setStatus] = useState<'working' | 'done' | 'failed'>('working');
  const [note, setNote] = useState('');
  const [tool, setTool] = useState<'keep' | 'erase'>(ready ? 'erase' : 'keep');
  const [size, setSize] = useState(6);
  const [steps, setSteps] = useState<HTMLCanvasElement[]>([]);

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    let live = true;
    const show = (result: HTMLCanvasElement) => {
      const c = view.current!;
      c.width = result.width;
      c.height = result.height;
      c.getContext('2d')!.drawImage(result, 0, 0);
      setStatus('done');
    };
    if (ready) show(source);
    else {
      cutOut(source, findClothes).then((cut) => {
        if (!live) return;
        show(cut.empty ? source : cut.canvas);
        if (cut.empty) setNote('No clothes were found, so the whole picture is kept. Erase the background with the brush.');
        else if (cut.byColor) setNote('The automatic cut-out is not running, so this one was made by colour only. Check dark areas and paint them back in if needed.');
      }, (e: Error) => {
        if (!live) return;
        setNote(e.message);
        setStatus('failed');
      });
    }
    return () => { live = false; };
  }, [source, ready]);

  const paint = (e: PointerEvent) => {
    const c = view.current!, ctx = c.getContext('2d')!, box = c.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * c.width, y = ((e.clientY - box.top) / box.height) * c.height;
    const [fx, fy] = last.current ?? [x, y], radius = (size / 200) * c.height;
    // Trace the stroke as dots, close enough together to join up.
    const count = Math.max(1, Math.ceil(Math.hypot(x - fx, y - fy) / (radius * 0.25)));
    const path = new Path2D();
    for (let i = 0; i <= count; i++) {
      const px = fx + ((x - fx) * i) / count, py = fy + ((y - fy) * i) / count;
      path.moveTo(px + radius, py);
      path.arc(px, py, radius, 0, Math.PI * 2);
    }
    ctx.save();
    if (tool === 'erase') {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fill(path);
    } else {
      ctx.clip(path);
      ctx.drawImage(source, 0, 0);
    }
    ctx.restore();
    last.current = [x, y];
  };
  const hover = (e: PointerEvent) => {
    const c = view.current!, box = c.getBoundingClientRect(), d = (size / 100) * box.height;
    ring.current!.style.cssText = `display:block;width:${d}px;height:${d}px;left:${e.clientX - box.left + c.offsetLeft}px;top:${e.clientY - box.top + c.offsetTop}px`;
  };
  const undo = () => {
    const c = view.current!, ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(steps[steps.length - 1], 0, 0);
    setSteps(steps.slice(0, -1));
  };

  return (
    <dialog ref={dialog} className="cutout" aria-labelledby="cutout-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="cutout-title">{title}</h2>
      <p>{status === 'working' ? 'Finding the clothes. This takes a few seconds.'
        : ready ? 'This picture is already cut out. Erase anything you do not want.'
          : 'If something is missing, paint over it with Bring back. If something is left over, paint over it with Erase.'}</p>
      <div className={status === 'working' ? 'checker busy' : 'checker'}>
        <canvas
          ref={view}
          onPointerDown={(e) => {
            if (status !== 'done' || e.button) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setSteps([...steps.slice(-11), copy(view.current!)]);
            last.current = null;
            paint(e);
          }}
          onPointerMove={(e) => {
            hover(e);
            if (e.currentTarget.hasPointerCapture(e.pointerId)) paint(e);
          }}
          onPointerLeave={() => { ring.current!.style.display = 'none'; }}
        />
        <div ref={ring} className="ring" />
      </div>
      {note && <p className={status === 'failed' ? 'note bad' : 'note'}>{note}</p>}
      <div className="row">
        {!ready && (
          <div className="tabs" role="group" aria-label="Brush">
            <button aria-pressed={tool === 'keep'} onClick={() => setTool('keep')}>Bring back</button>
            <button aria-pressed={tool === 'erase'} onClick={() => setTool('erase')}>Erase</button>
          </div>
        )}
        <label className="slider">
          <span>Brush size</span>
          <input type="range" min={1} max={25} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        <button className="btn quiet" disabled={!steps.length} onClick={undo}>Undo</button>
      </div>
      <div className="row">
        {onSplit && <button className="btn quiet" onClick={onSplit}>It shows front and back</button>}
        <span className="grow" />
        <button className="btn quiet" onClick={onCancel}>Cancel</button>
        <button className="btn main" disabled={status !== 'done'} onClick={() => onDone(copy(view.current!))}>Use this cut-out</button>
      </div>
    </dialog>
  );
}
