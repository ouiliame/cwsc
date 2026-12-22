// Use the real examples, including import-only files. A glob over build/ would
// accidentally count generated files or miss a nested source directory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { globSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = '../../contracts/examples'
const parse = (...args) => execFileSync('tree-sitter', args, { encoding: 'utf8', stdio: 'pipe' })
const files = globSync('*/cwsproject.json', { cwd: root })
  .flatMap((config) => {
    const { sourceDir = 'src' } = JSON.parse(readFileSync(join(root, config)))
    return globSync(join(config, '..', sourceDir, '**/*.cws').replaceAll('\\', '/'), { cwd: root })
  })
  .sort()
assert(files.length)
const counts = {}
for (const path of files) {
  const tree = parse('parse', '--no-ranges', join(root, path))
  assert.match(tree, /^\(source_file\s/)
  assert.doesNotMatch(tree, /\((ERROR|MISSING)\b/, path)
  const rows = {}
  for (const [, kind] of tree.matchAll(
    /\((contract|interface|handler|reply_handler|function|state_field|struct|enum|import_statement)\b/g
  )) {
    rows[kind] = (rows[kind] || 0) + 1
  }
  assert(Object.keys(rows).length, path)
  counts[path.replaceAll('\\', '/')] = rows
}
const snapshot = 'test/examples.json'
if (process.argv.includes('--update'))
  writeFileSync(snapshot, JSON.stringify(counts, null, 2) + '\n')
assert.deepEqual(counts, JSON.parse(readFileSync(snapshot)))
const counter = join(root, 'counter/src/Counter.cws')
for (const [query, capture] of [
  ['highlights', 'keyword'],
  ['tags', 'definition.method'],
]) {
  const matches = parse('query', 'queries/' + query + '.scm', counter)
  assert(matches.includes(capture) && matches.includes('#increment'))
}
console.log(files.length + ' example sources parsed and checked. Highlight and tag queries passed.')

// The docs include links back to examples. Check those links, the authored
// samples and each registry library and consumer from the same checkout.
const extra = globSync(
  [
    'apps/web/samples/**/*.cws',
    'apps/web/src/samples/*.cws',
    'contracts/lib/*/src/*.cws',
    'contracts/lib/*/example.cws',
  ],
  { cwd: '../..' }
).sort()
if (extra.length) {
  parse('parse', '--quiet', ...extra.map((path) => join('../..', path)))
  console.log(extra.length + ' website and package paths parsed.')
}
