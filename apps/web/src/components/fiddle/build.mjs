import { antlrBrowser } from '../../../../../packages/engine/browser-plugin.ts';

// As with Studio, bundle from the working source. Both the static renderer and
// its client worker must use the same parser as the lesson checks in this build.
const bundle = await Bun.build({
  entrypoints: ['../../packages/engine/index.ts'],
  target: 'browser',
  minify: true,
  plugins: [antlrBrowser],
});
if (!bundle.success) throw new AggregateError(bundle.logs, 'Inline interpreter build failed');
await Bun.write('src/generated/engine.mjs', bundle.outputs[0]);
