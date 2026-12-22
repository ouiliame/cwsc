import { createHash, randomUUID } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { CWScriptParser } from '../compiler/src/parser';
import catalog from './catalog.json';
import {
  archivePath,
  registryFiles,
  registryURL,
  type Entry,
  type Release,
} from './format';
import { archiveSchema, indexSchema, sameRanges } from './resolve';

export const digest = (data: Uint8Array | string) =>
  createHash('sha256').update(data).digest('hex');

export function read(path: string) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile()) throw new Error('Expected a regular file: ' + path);
  return readFileSync(path);
}

export function atomicWrite(path: string, text: string | Uint8Array) {
  const temp = path + '.' + randomUUID();
  writeFileSync(temp, text, { flag: 'wx' });
  renameSync(temp, path);
}

// Walk only validated descendants. Never follow a project-provided symlink.
export function inside(root: string, relative: string, create = false) {
  let dir = root;
  for (const part of relative.split('/')) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(part) || part === '.' || part === '..')
      throw new Error('Unsafe package path: ' + relative);
    dir = join(dir, part);
    if (create && !lstatSync(dir, { throwIfNoEntry: false })) mkdirSync(dir);
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory())
      throw new Error('Unsafe package directory: ' + dir);
  }
  return dir;
}

export function json(bytes: Uint8Array, label: string) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error('Invalid JSON in ' + label);
  }
}

export function verify(entry: Entry, bytes: Uint8Array) {
  const id = entry.name + '@' + entry.version;
  if (digest(bytes) !== entry.sha256)
    throw new Error('SHA-256 hash mismatch for ' + id);
  const archive = archiveSchema.parse(json(bytes, id));
  if (
    archive.name !== entry.name ||
    archive.version !== entry.version ||
    !sameRanges(entry.dependencies, archive.dependencies)
  )
    throw new Error('Archive metadata mismatch for ' + id);
  return archive;
}

export class Registry {
  private base = process.env.CWSC_REGISTRY || registryURL;
  private snapshot = registryFiles(catalog as Release[]);
  private cache = resolve(
    process.env.CWSC_CACHE ||
      join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'cwsc')
  );
  private indexFile = join(
    this.cache,
    digest(/^https?:/.test(this.base) ? this.base : resolve(this.base)) +
      '.json'
  );

  constructor(private offline: boolean) {}

  private async fetchFile(path: string) {
    const fallback =
      this.base === registryURL ? this.snapshot.get(path) : undefined;
    if (!this.offline) {
      if (!/^https?:/.test(this.base)) {
        const file = read(join(this.base, path));
        if (file) return file;
        throw new Error('Missing registry file ' + path);
      }
      const url = new URL(path, this.base.replace(/\/?$/, '/'));
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(10000),
          redirect: 'error',
        });
        if (response.ok) return Buffer.from(await response.arrayBuffer());
        throw new Error('HTTP ' + response.status);
      } catch (error) {
        if (!fallback)
          throw new Error(
            `Cannot fetch ${url}: ${error}. Try --offline with a warm cache`
          );
        console.warn(
          'Registry unavailable. Using the bundled release for ' + path
        );
      }
    }
    if (fallback) return Buffer.from(fallback);
    throw new Error(
      'Offline cache miss for ' + path + '. Run cwsc install online first'
    );
  }

  async index() {
    const bytes =
      (this.offline && read(this.indexFile)) ||
      (await this.fetchFile('index.json'));
    const entries = indexSchema.parse(json(bytes, 'registry index'));
    if (!this.offline) {
      mkdirSync(this.cache, { recursive: true });
      atomicWrite(this.indexFile, bytes);
    }
    return entries;
  }

  async install(entry: Entry, dir: string) {
    const file = entry.sha256 + '.json';
    const local = join(dir, file);
    const cached = join(this.cache, file);
    const installed = read(local);
    const bytes =
      installed ?? read(cached) ?? (await this.fetchFile(archivePath(entry)));
    const archive = verify(entry, bytes);
    if (!installed) {
      // Reject package-local paths before caching even a correctly hashed
      // archive. The module linker enforces the same rule when compiling.
      const parsed = CWScriptParser.parse(archive.files['src/lib.cws']);
      for (const stmt of parsed.ast.stmts.toArray()) {
        if (stmt.$kind !== 'ImportStmt') continue;
        const name = stmt.src.value.slice(1, -1);
        if (!Object.hasOwn(archive.dependencies, name))
          throw new Error(
            'Unsafe or undeclared import in ' + entry.name + ': ' + name
          );
      }
      if (parsed.diagnostics.some((d) => d.severity === 1))
        throw new Error('Invalid CWScript source in ' + entry.name);
      mkdirSync(this.cache, { recursive: true });
      atomicWrite(cached, bytes);
      atomicWrite(local, bytes);
    }
  }
}
