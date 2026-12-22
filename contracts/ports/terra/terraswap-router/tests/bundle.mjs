import { resolve } from 'node:path';
import { antlrBrowser } from '../../../../../packages/engine/browser-plugin.ts';

// Build the site session with a local host. The runtime and interpreter stay unchanged.
export async function bundleFiddle(here, title) {
  const bundle = await Bun.build({
    entrypoints: [resolve(here, 'fiddle.mjs')],
    target: 'browser',
    minify: true,
    loader: { '.cws': 'text' },
    plugins: [
      antlrBrowser,
      {
        name: 'local-chain-mock',
        setup(build) {
          build.onResolve({ filter: /generated\/engine\.mjs$/ }, () => ({
            path: resolve(here, 'mock-host.mjs'),
          }));
        },
      },
    ],
  });
  if (!bundle.success) throw new AggregateError(bundle.logs);
  const js = await bundle.outputs[0].text();
  const url = 'data:text/javascript;base64,' + Buffer.from(js).toString('base64');
  const template = await Bun.file(resolve(import.meta.dir, 'session.html')).text();
  await Bun.write(
    resolve(here, '../build/fiddle.html'),
    template.replaceAll('{{TITLE}}', title).replace(/['"]BUNDLE['"]/, JSON.stringify(url)),
  );
  return import(url);
}
