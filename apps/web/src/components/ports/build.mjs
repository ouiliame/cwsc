import { resolve } from 'node:path';
import { antlrBrowser } from '../../../../../packages/engine/browser-plugin.ts';

const record = process.argv.includes('--record');
const build = await Bun.build({
  entrypoints: [resolve(import.meta.dir, record ? 'record.mjs' : 'worker.mjs')],
  target: 'browser',
  minify: true,
  loader: { '.cws': 'text' },
  plugins: [antlrBrowser, {
    name: 'contract-hosts',
    setup(builder) {
      // Only the CWFiddle runtime imports the generated engine. The supplied
      // hosts extend the original engine directly.
      builder.onResolve({ filter: /generated\/engine\.mjs$/ }, () => ({
        path: resolve(import.meta.dir, 'host.mjs'),
      }));
      // These four fixture modules read their local .cws files with node:fs.
      builder.onLoad({ filter: /\/(swaprouter|interchain-balance|tickets|send-to-burn-address)\/fiddle\.mjs$/ }, async ({ path }) => {
        const { source, config } = await import(path);
        return { contents: 'export default ' + JSON.stringify({ source, config }), loader: 'js' };
      });
    },
  }],
});
if (!build.success) throw new AggregateError(build.logs);
if (record) {
  const path = resolve('.cache/port-traces.mjs');
  await Bun.write(path, build.outputs[0]);
  const { default: traces } = await import(path);
  await Bun.write('src/generated/port-traces.json', JSON.stringify(traces));
} else {
  await Bun.write(Bun.stdout, build.outputs[0]);
}
