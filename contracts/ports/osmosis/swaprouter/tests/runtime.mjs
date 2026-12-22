import { resolve } from 'node:path';
import { antlrBrowser } from '../../../../../packages/engine/browser-plugin.ts';

// Build the same browser runtime as the site without writing to its output tree.
const root = resolve(import.meta.dir, '../../../../..');
const bundle = await Bun.build({
  entrypoints: [resolve(root, 'apps/web/src/components/fiddle/runtime.mjs')],
  target: 'browser',
  outdir: resolve(import.meta.dir, "../build/fiddle"),
  minify: true,
  plugins: [antlrBrowser, {
    name: 'current-engine',
    setup(build) {
      build.onResolve({ filter: /generated\/engine\.mjs$/ }, () => ({
        path: resolve(root, 'packages/engine/index.ts'),
      }));
    },
  }],
});
if (!bundle.success) throw new AggregateError(bundle.logs);
export const { session } = await import(bundle.outputs[0].path);
