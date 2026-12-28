import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { crop, type Box } from './image';

export type Side = 'front' | 'back';
export type Boxes = Partial<Record<Side, Box>>;
type Props = { source: HTMLCanvasElement; start: Boxes; onDone: (boxes: Boxes) => void; onWhole?: () => void; onCancel: () => void };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Picks the front and the back out of one picture that shows both. */
export default function Sheet({ source, start, onDone, onWhole, onCancel }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const [boxes, setBoxes] = useState(start);
  const drag = useRef<{ side: Side; corner: boolean; x: number; y: number; from: Box } | null>(null);
  const sides = Object.keys(boxes) as Side[];
  const W = source.width, H = source.height, least = Math.min(W, H) * 0.05;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    const small = crop(source, { x: 0, y: 0, w: W, h: H }, 1200);
    view.current!.width = small.width;
    view.current!.height = small.height;
    view.current!.getContext('2d')!.drawImage(small, 0, 0);
  }, [source, W, H]);

  const change = (side: Side, from: Box, dx: number, dy: number, corner: boolean) =>
    setBoxes((all) => ({
      ...all,
      [side]: corner
        ? { ...from, w: clamp(from.w + dx, least, W - from.x), h: clamp(from.h + dy, least, H - from.y) }
        : { ...from, x: clamp(from.x + dx, 0, W - from.w), y: clamp(from.y + dy, 0, H - from.h) },
    }));
  const grab = (side: Side, corner: boolean) => (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { side, corner, x: e.clientX, y: e.clientY, from: boxes[side]! };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const k = W / view.current!.clientWidth;
    change(d.side, d.from, (e.clientX - d.x) * k, (e.clientY - d.y) * k, d.corner);
  };
  const drop = () => { drag.current = null; };
  const nudge = (side: Side, corner: boolean) => (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    change(side, boxes[side]!, step[0] * W * 0.01, step[1] * W * 0.01, corner);
  };

  return (
    <dialog ref={dialog} className="cutout" aria-labelledby="sheet-title" onCancel={(e) => { e.preventDefault(); onCancel(); }}>
      <h2 id="sheet-title">{sides.length > 1 ? 'Front and back in one picture' : `Pick the ${sides[0]}`}</h2>
      <p>Fit {sides.length > 1 ? 'each box around one side' : 'the box around it'}. Drag a box to move it, or its corner to resize it.</p>
      <div className="sheet" onPointerMove={move} onPointerUp={drop} onPointerCancel={drop}>
        <canvas ref={view} />
        {sides.map((side) => {
          const b = boxes[side]!;
          return (
            <div key={side} className="box" role="group" tabIndex={0} aria-label={`${side} box. Move with the arrow keys.`}
              style={{ left: `${(b.x / W) * 100}%`, top: `${(b.y / H) * 100}%`, width: `${(b.w / W) * 100}%`, height: `${(b.h / H) * 100}%` }}
              onPointerDown={grab(side, false)} onKeyDown={nudge(side, false)}>
              <span>{side === 'front' ? 'Front' : 'Back'}</span>
              <i role="group" tabIndex={0} aria-label={`${side} box corner. Resize with the arrow keys.`} onPointerDown={grab(side, true)} onKeyDown={nudge(side, true)} />
            </div>
          );
        })}
      </div>
      <div className="row">
        {sides.length > 1 && <button className="btn quiet" onClick={() => setBoxes({ front: boxes.back, back: boxes.front })}>Swap</button>}
        {onWhole && <button className="btn quiet" onClick={onWhole}>Use whole picture</button>}
        <span className="grow" />
        <button className="btn quiet" onClick={onCancel}>Cancel</button>
        <button className="btn main" onClick={() => onDone(boxes)}>Continue</button>
      </div>
    </dialog>
  );
}
