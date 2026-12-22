import { execFileSync } from 'node:child_process';

// Use the same parser shims as Studio. Resolve chain fixtures at build time so
// a static deployment can run without a server or access to upstream sources.
export function GET() {
  const script = execFileSync('bun', ['src/components/ports/build.mjs'], { maxBuffer: 4_000_000 });
  return new Response(new Uint8Array(script), { headers: { 'Content-Type': 'text/javascript' } });
}
