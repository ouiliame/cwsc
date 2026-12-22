import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import type { APIRoute } from 'astro';

// Astro emits ordinary static files. Only ship the release list and its notices.
export function getStaticPaths() {
  const project = resolve('../../packages/cwsimulate');
  const dir = resolve(project, 'dist');
  const artifacts = resolve(dir, 'artifacts');
  return [
    { params: { file: 'runtime.js' }, props: { worker: true } },
    ...['cwsimulate.js', 'NOTICE.txt'].map((file) => ({
      params: { file },
      props: { path: resolve(dir, file) },
    })),
    ...readdirSync(artifacts)
      .filter((file) => file.endsWith('.wasm'))
      .map((file) => ({ params: { file }, props: { path: resolve(artifacts, file) } })),
  ];
}

export const GET: APIRoute = ({ props, params }) => {
  const content = props.worker
    ? execFileSync('bun', ['src/components/studio/build.mjs'], { maxBuffer: 5_000_000 })
    : readFileSync(props.path);
  const type = params.file!.endsWith('.wasm')
    ? 'application/wasm'
    : params.file!.endsWith('.js')
      ? 'text/javascript'
      : 'text/plain';
  return new Response(new Uint8Array(content), { headers: { 'Content-Type': type } });
};
