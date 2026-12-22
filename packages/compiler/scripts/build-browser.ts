import { join } from 'node:path';
import { getBuffer } from '@dprint/rustfmt';

// Keep the worker self-contained. Browsers cap synchronous Wasm compilation
// on the main thread, so the module initializes rustfmt once on import.
const result = await Bun.build({
  entrypoints: ['src/browser.ts'],
  outdir: 'dist/browser',
  naming: 'cwsc.js',
  target: 'browser',
  minify: true,
  plugins: [
    {
      name: 'inline-rustfmt',
      setup(build) {
        build.onResolve({ filter: /^(assert|util)$/ }, ({ path }) => ({
          path: join(import.meta.dir, `antlr-${path}.cjs`),
        }));
        build.onResolve({ filter: /^@dprint\/rustfmt$/ }, () => ({
          path: 'rustfmt',
          namespace: 'inline',
        }));
        build.onLoad({ filter: /.*/, namespace: 'inline' }, () => {
          const data = Buffer.from(
            Bun.gzipSync(new Uint8Array(getBuffer()))
          ).toString('base64');
          return {
            loader: 'js',
            contents: `export function getBuffer() {
              const bytes = Uint8Array.from(atob("${data}"), c => c.charCodeAt(0));
              // Bun 1.2 can import the bundle but lacks the browser stream API.
              if (typeof DecompressionStream === 'undefined' && globalThis.Bun?.gunzipSync) {
                return globalThis.Bun.gunzipSync(bytes);
              }
              const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
              return new Response(stream).arrayBuffer();
            }`,
          };
        });
      },
    },
  ],
});
if (!result.success)
  throw new AggregateError(result.logs, 'Browser bundle failed');
await Bun.write('dist/browser/cwsc.d.ts', Bun.file('src/browser-api.d.ts'));
