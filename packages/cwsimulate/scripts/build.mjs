import { build } from 'esbuild';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';

// The VM's instance module imports native signature code unconditionally.
// None of our contracts uses it. Calls must fail rather than report success.
const bundle = await build({
  entryPoints: ['index.ts'],
  outfile: 'dist/cwsimulate.js',
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  bundle: true,
  legalComments: 'eof',
  minify: true,
  metafile: true,
  plugins: [
    {
      name: 'unused-signature-host',
      setup(build) {
        build.onResolve({ filter: /^secp256k1$/ }, () => ({
          path: 'secp256k1',
          namespace: 'unsupported',
        }));
        build.onLoad({ filter: /.*/, namespace: 'unsupported' }, () => ({
          contents:
            'export function ecdsaVerify() { throw Error("Unsupported signature host") } export { ecdsaVerify as ecdsaRecover }',
        }));
      },
    },
  ],
});
cpSync('artifacts', 'dist/artifacts', { recursive: true });
const packages = new Set(
  Object.keys(bundle.metafile.inputs)
    .map((f) => f.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//)?.[1])
    .filter(Boolean)
);
let notices = '';
for (const folder of packages) {
  const { name, version } = JSON.parse(readFileSync(folder + '/package.json', 'utf8'));
  if (['@cosmjs/crypto', 'elliptic', 'secp256k1'].includes(name)) {
    throw Error('Unexpected signature dependency in the simulator bundle: ' + name);
  }
  const license =
    name === '@cosmjs/encoding'
      ? ['NOTICE', 'LICENSE'].map((n) => readFileSync('licenses/cosmjs-' + n, 'utf8')).join('\n')
      : ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-MIT']
          .map((file) => {
            try {
              return readFileSync(folder + '/' + file, 'utf8');
            } catch {
              return '';
            }
          })
          .find(Boolean);
  if (!license) throw Error('Missing license for ' + name);
  notices += `${name} ${version}\n${license}\n\n`;
}
writeFileSync('dist/NOTICE.txt', notices);
console.log('Browser ESM', bundle.metafile.outputs['dist/cwsimulate.js'].bytes, 'bytes');
