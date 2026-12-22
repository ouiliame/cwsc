import { join, resolve } from 'node:path';
import { antlrBrowser } from '../../../../packages/engine/browser-plugin';

// A standalone file leaves the workspace, so carry the runtime's notices with it.
async function notices(inputs: string[]) {
  const packages = new Map<string, string>();
  for (const path of inputs) {
    const match = path
      .replaceAll('\\', '/')
      .match(/^.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/);
    if (match) packages.set(match[0], match[1]);
  }
  const licenses = [];
  for (const [path, name] of packages) {
    const file =
      name === 'vscode-languageserver-types' ? 'License.txt' : 'LICENSE';
    licenses.push(
      name + '\n' + (await Bun.file(join(path, file)).text()).trim(),
    );
  }
  return licenses.join('\n\n');
}

export async function bundleFiddle(dir: string, clock = false) {
  const entry = join(dir, 'build/entry.ts');
  await Bun.write(
    entry,
    `export { session } from '../../../../../apps/web/src/components/fiddle/runtime.mjs';
    ${clock ? "export { advance } from '../host';" : 'export const advance = null;'}`,
  );
  // Use the site's actual CWFiddle runtime. Inject the local host only in this bundle.
  const bundle = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    minify: true,
    absPaths: ['metafile'],
    metafile: true,
    plugins: [
      antlrBrowser,
      {
        name: 'port-mock',
        setup(build) {
          build.onResolve({ filter: /generated\/engine\.mjs$/ }, () => ({
            path: join(dir, 'host.ts'),
          }));
        },
      },
    ],
  });
  if (!bundle.success) throw new AggregateError(bundle.logs);
  const dependencies = await notices(Object.keys(bundle.metafile!.inputs));
  const code = await bundle.outputs[0].text();
  const output = join(dir, 'build/runtime.mjs');
  await Bun.write(output, code);
  const { session, advance } = await import(output);

  async function page(
    folder: string,
    title: string,
    hint: string,
    text: string,
    config: object,
    action: string,
  ) {
    const brand = resolve(import.meta.dir, '../../../../packages/brand');
    const license = Bun.file(resolve(dir, folder, 'LICENSE'));
    const data = JSON.stringify({
      title,
      hint,
      text,
      config,
      action,
      licenses: [
        await Bun.file(resolve(import.meta.dir, '../../../../LICENSE')).text(),
        (await license.exists()) ? await license.text() : '',
        dependencies,
      ]
        .join('\n')
        .trim(),
    }).replaceAll('<', '\\u003c');
    const logo = await Bun.file(join(brand, 'logo.svg')).text();
    const tokens = await Bun.file(join(brand, 'tokens.css')).text();
    const html = (await Bun.file(join(import.meta.dir, 'fiddle.html')).text())
      .replace('/*TOKENS*/', () => tokens)
      .replace('<!--LOGO-->', () => logo)
      .replace('/*CONFIG*/', () => data)
      .replace('/*RUNTIME*/', () => btoa(Buffer.from(code).toString('binary')));
    const file = resolve(dir, folder, 'build/fiddle.html');
    await Bun.write(file, html);
    console.log('Verified CWFiddle mock session', file);
  }

  return { session, advance, page };
}
