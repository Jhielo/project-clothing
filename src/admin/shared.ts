/** Calls the admin API. Rejects with a message that can be shown to the user. */
export async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  let res: Response;
  try {
    res = await fetch(`/api/admin/${path}`, {
      method,
      headers: body && !raw ? { 'Content-Type': 'application/json' } : undefined,
      body: raw ? body : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('The server is not answering. Check that it is running, then try again.');
  }
  const value = await res.json().catch(() => null);
  if (!res.ok || value === null) throw Object.assign(new Error(value?.error ?? `The server answered with an error (${res.status}).`), { status: res.status });
  return value as T;
}

export const imagesIn = (files: FileList | null) => [...(files ?? [])].filter((f) => f.type.startsWith('image/'));

/** Puts the front first when two files are dropped together. */
export function frontAndBack(files: File[]) {
  const isBack = (f: File) => /back|rear|behind/i.test(f.name);
  return files.length === 2 && isBack(files[0]) && !isBack(files[1]) ? [files[1], files[0]] : files;
}

/** "tech-jacket_FRONT.png" becomes "Tech jacket". Camera names such as IMG_1234 become nothing. */
export function nameFrom(file: File) {
  const words = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')
    .replace(/\b(front|back|rear|final|copy|removebg|preview|transparent|png|jpe?g|webp)\b/gi, '').replace(/\s+/g, ' ').trim();
  if (!/[a-z]{3}/i.test(words) || /^(img|dsc|pxl|image|photo|screenshot|whatsapp|untitled)\b/i.test(words)) return '';
  return words[0].toUpperCase() + words.slice(1);
}

/** Asks the server which pixels are clothes. Takes 1024 × 1024 RGB and returns one byte per pixel. */
export async function findClothes(rgb: Blob) {
  const res = await fetch('/api/admin/cutout', { method: 'POST', body: rgb });
  if (!res.ok) {
    const value = await res.json().catch(() => null);
    throw Object.assign(new Error(res.status === 401 ? 'You were signed out. Sign in again, then retry.' : value?.error ?? 'The cut-out failed.'), { status: res.status });
  }
  return new Uint8Array(await res.arrayBuffer());
}
