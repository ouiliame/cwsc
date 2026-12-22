import { href } from '@/utils/site';
import type { Session, Draft, Snapshot } from './types';
import { modes } from './config';

let next = 0;
let engine: Worker | undefined;
const pending = new Map<number, { resolve: (value: any) => void; reject: (e: Error) => void }>();

function stop(message: string) {
  engine?.terminate();
  engine = undefined;
  for (const p of pending.values()) p.reject(new Error(message));
  pending.clear();
}

export async function ask<T>(data: object): Promise<T> {
  if (!engine) {
    engine = new Worker(href('studio/runtime.js'), { type: 'module' });
    engine.onmessage = ({ data: { id, error, result } }) => {
      const task = pending.get(id);
      if (error) task?.reject(new Error(error));
      else task?.resolve(result);
    };
    engine.onerror = () => stop('The simulation worker could not start. Reload to retry.');
  }
  const id = ++next;
  const timeout = window.setTimeout(
    () => stop('The simulation took too long. The last saved state is intact.'),
    20000
  );
  try {
    return await new Promise<T>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      engine!.postMessage({ ...data, id });
    });
  } finally {
    clearTimeout(timeout);
    pending.delete(id);
  }
}

export const simulate = (draft: Draft, options: object = {}) => ask<Snapshot>({ draft, ...options });
const key = 'cwscript.studio.v1';

export function save(session: Session, permanent = false) {
  try {
    const text = JSON.stringify(session);
    sessionStorage.setItem(key, text);
    if (permanent) localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

export function saved(permanent = false) {
  try {
    return (!permanent && sessionStorage.getItem(key)) || localStorage.getItem(key);
  } catch {
    return null;
  }
}

const limit = 5_000_000;
export async function restore(text: string): Promise<Session> {
  if (text.length > limit) throw Error('This session exceeds 5 MB.');
  const s: Session = JSON.parse(text);
  if (
    s?.version !== 1 ||
    !Array.isArray(s.files) ||
    !Array.isArray(s.chains) ||
    !Number.isInteger(s.current) ||
    !s.files[s.current] ||
    !Number.isInteger(s.selected) ||
    !s.chains[s.selected] ||
    !s.files.every((f) => typeof f?.name === 'string' && typeof f.source === 'string') ||
    !s.chains.every(
      (c) =>
        typeof c?.name === 'string' &&
        typeof c.log === 'string' &&
        Object.hasOwn(modes, c.mode) &&
        (!c.pin || typeof c.pin.address === 'string')
    )
  ) {
    throw Error('This file does not contain a studio session.');
  }
  // Validate every log against its real backend before replacing the workspace.
  for (const draft of s.chains) {
    draft.log = (await simulate(draft)).log;
  }
  return s;
}

export async function share(session: Session) {
  const bytes = new Blob([JSON.stringify(session)]).stream().pipeThrough(new CompressionStream('gzip'));
  const data = new Uint8Array(await new Response(bytes).arrayBuffer());
  const encoded = btoa(Array.from(data, (byte) => String.fromCharCode(byte)).join(''));
  return location.origin + location.pathname + '#session=' + encoded;
}

export async function unpack(hash: string) {
  const data = Uint8Array.from(atob(hash), (c) => c.charCodeAt(0));
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const decoder = new TextDecoder();
  let text = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    if (text.length > limit) {
      await reader.cancel();
      throw Error('The shared session exceeds 5 MB.');
    }
  }
  return text + decoder.decode();
}
