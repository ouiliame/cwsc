import { execFileSync } from 'node:child_process';
import type { APIRoute } from 'astro';

// Keep the parser shims in sync with the engine. The site serves one static worker.
export const GET: APIRoute = () => {
  const worker = execFileSync('bun', ['src/components/academy/build.mjs'], { maxBuffer: 5_000_000 });
  return new Response(new Uint8Array(worker), { headers: { 'Content-Type': 'text/javascript' } });
};
