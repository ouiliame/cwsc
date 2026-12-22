import { antlrBrowser } from '../../../../../packages/engine/browser-plugin.ts';

const bundle = await Bun.build({
  entrypoints: [import.meta.dir + '/runtime.mjs'],
  target: 'browser',
  minify: true,
  plugins: [antlrBrowser],
});
if (!bundle.success) throw new AggregateError(bundle.logs, 'Studio worker failed');
await Bun.write(Bun.stdout, bundle.outputs[0]);
