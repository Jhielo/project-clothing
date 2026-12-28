import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { Product, Session } from '../types';
import Editor from './Editor';
import { call, imagesIn } from './shared';
import './admin.css';

export default function Admin() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => {
    call<Session>('GET', 'session').then(setSession, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    document.title = 'Admin · BLACKROSE';
    refresh();
  }, [refresh]);

  if (error) return <main className="gate"><p className="note bad" role="alert">{error}</p></main>;
  if (!session) return null;
  return session.authed ? <Pieces onSignedOut={refresh} /> : <Gate session={session} onDone={refresh} />;
}

function Gate({ session, onDone }: { session: Session; onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const first = session.needsSetup;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await call('POST', first ? 'setup' : 'login', { password });
      onDone();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <main className="gate">
      <i className="mark" />
      {first && !session.canSetup ? (
        <>
          <h1>No password yet</h1>
          <p>Open this page on the computer that runs the site to choose one, or start the server with ADMIN_PASSWORD set.</p>
        </>
      ) : (
        <form onSubmit={submit}>
          <h1>{first ? 'Choose a password' : 'Sign in'}</h1>
          {first && <p>You will use it to add and change clothes. At least 8 characters.</p>}
          <input type="password" aria-label="Password" autoFocus required minLength={first ? 8 : undefined}
            autoComplete={first ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="note bad" role="alert">{error}</p>}
          <button className="btn main" disabled={busy}>{first ? 'Save and continue' : 'Sign in'}</button>
        </form>
      )}
    </main>
  );
}

function Pieces({ onSignedOut }: { onSignedOut: () => void }) {
  const [list, setList] = useState<Product[] | null>(null);
  const [editing, setEditing] = useState<{ product: Product | null; files: File[] } | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<Product | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  const fail = useCallback((e: Error & { status?: number }) => {
    if (e.status === 401) onSignedOut();
    else setMessage({ text: e.message, bad: true });
  }, [onSignedOut]);
  const reload = useCallback(() => call<Product[]>('GET', 'products').then(setList, fail), [fail]);
  useEffect(() => void reload(), [reload]);

  const add = (all: FileList | null) => {
    const files = imagesIn(all);
    if (!files.length) return setMessage({ text: 'That is not a picture. Use a PNG, JPG or WebP file.', bad: true });
    if (files.length > 2) return setMessage({ text: 'Add one piece at a time: its front picture, and its back if you have one.', bad: true });
    setMessage(null);
    setEditing({ product: null, files });
  };
  const move = (from: number, to: number) => {
    const next = [...list!];
    next.splice(to, 0, ...next.splice(from, 1));
    setList(next);
    call('PUT', 'order', { ids: next.map((p) => p.id) }).catch((e) => { fail(e); reload(); });
  };
  const toggle = (p: Product) => {
    setList(list!.map((x) => (x === p ? { ...p, visible: !p.visible } : x)));
    call('PUT', `products/${p.id}`, { ...p, visible: !p.visible }).catch((e) => { fail(e); reload(); });
  };
  const remove = async (p: Product) => {
    setRemoving(null);
    try {
      await call('DELETE', `products/${p.id}`);
      setMessage({ text: `${p.name} was deleted.` });
    } catch (e) {
      fail(e as Error);
    }
    reload();
  };

  if (editing) {
    return (
      <Editor
        product={editing.product}
        files={editing.files}
        onClose={() => setEditing(null)}
        onSignedOut={onSignedOut}
        onSaved={(p) => {
          setEditing(null);
          setMessage({ text: p.visible ? `${p.name} is saved and on the site.` : `${p.name} is saved. It is hidden from the site.` });
          reload();
        }}
      />
    );
  }

  return (
    <div className="admin">
      <header className="top">
        <i className="mark" />
        <h1>Clothes</h1>
        <span className="grow" />
        <a className="btn quiet" href="/" target="_blank">View site</a>
        <button className="btn quiet" onClick={() => call('POST', 'logout').then(onSignedOut, fail)}>Sign out</button>
      </header>

      <button
        className={over ? 'drop over' : 'drop'}
        onClick={() => picker.current!.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
      >
        <strong>Add clothes</strong>
        <span>Drop the front and back here, or one picture that shows both. Or click to choose.</span>
        <small>Transparent PNG looks best. Photos on a plain or softly fading background are cut out for you.</small>
      </button>
      <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden
        onChange={(e) => { add(e.target.files); e.target.value = ''; }} />

      {message && <p className={message.bad ? 'note bad' : 'note'} role="status">{message.text}</p>}

      {list?.length === 0 && <p className="nothing">No clothes yet. The first piece you add opens the site.</p>}
      <ul className="pieces">
        {list?.map((p, i) => (
          <li key={p.id} className={p.visible ? '' : 'off'}>
            <button className="piece" onClick={() => setEditing({ product: p, files: [] })}>
              <span className="thumb" style={{ background: p.variants[0].wall }}><img src={p.variants[0].front} alt="" loading="lazy" /></span>
              <span className="what">
                <strong>{p.name}</strong>
                <span>{[p.price, p.variants.map((v) => v.name).join(', ')].filter(Boolean).join(' · ')}</span>
              </span>
            </button>
            <label className="switch"><input type="checkbox" checked={p.visible} onChange={() => toggle(p)} /><span>{p.visible ? 'On site' : 'Hidden'}</span></label>
            <div className="acts">
              <button className="btn quiet icon" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={`Move ${p.name} up`}>↑</button>
              <button className="btn quiet icon" disabled={i === list.length - 1} onClick={() => move(i, i + 1)} aria-label={`Move ${p.name} down`}>↓</button>
              <button className="btn quiet" onClick={() => setRemoving(p)}>Delete</button>
            </div>
          </li>
        ))}
      </ul>

      {removing && (
        <dialog className="ask" ref={(d) => { if (d && !d.open) d.showModal(); }} onCancel={() => setRemoving(null)} aria-labelledby="ask-title">
          <h2 id="ask-title">Delete {removing.name}?</h2>
          <p>Its pictures are deleted too, and this cannot be undone. To take it off the site for now, switch it to Hidden instead.</p>
          <div className="row">
            <span className="grow" />
            <button className="btn quiet" onClick={() => setRemoving(null)}>Keep it</button>
            <button className="btn danger" onClick={() => remove(removing)}>Delete</button>
          </div>
        </dialog>
      )}
    </div>
  );
}
