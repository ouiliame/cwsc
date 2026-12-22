import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { EngineError, type Description } from '../engine/api.ts';
import catalog from './artifacts/catalog.json' with { type: 'json' };

type Entry = { id: string; sha256: string; source: string; description: Description };
const entries = catalog as Entry[];
const modules = new Map<string, WebAssembly.Module>();

export const examples = Object.freeze(
  entries.map(({ id, sha256, source, description }) =>
    Object.freeze({
      id,
      sha256,
      source,
      name: description.name,
    })
  )
);

function lookup(source: string) {
  const entry = entries.find((item) => item.source === source);
  if (!entry)
    throw new EngineError(
      'No matching release Wasm for this source. Use the interpreter for edits.'
    );
  return entry;
}

export function inspect(source: string): Description {
  return structuredClone(lookup(source).description);
}

export function codeFor(source: string) {
  const entry = lookup(source);
  const module = modules.get(entry.sha256);
  if (!module) throw new EngineError(`Load ${entry.id}.wasm before storing or replaying it.`);
  return { ...entry, module };
}

export function registerExample(input: Uint8Array | ArrayBuffer, expectedId?: string) {
  const bytes = new Uint8Array(input instanceof ArrayBuffer ? input.slice(0) : input);
  const digest = bytesToHex(sha256(bytes));
  const entry = entries.find((item) => item.sha256 === digest);
  if (!entry || (expectedId !== undefined && entry.id !== expectedId))
    throw new EngineError('Wasm checksum does not match the release catalog.');
  if (!modules.has(digest)) modules.set(digest, new WebAssembly.Module(bytes));
  return entry.source;
}

export async function loadExample(
  id: string,
  directory = new URL('./artifacts/', import.meta.url)
) {
  const entry = entries.find((e) => e.id === id);
  if (!entry) throw new EngineError('Unknown example ' + id);
  const response = await fetch(new URL(id + '.wasm', directory));
  if (!response.ok) throw new EngineError(`Cannot fetch ${id}.wasm (HTTP ${response.status})`);
  return registerExample(await response.arrayBuffer(), id);
}
