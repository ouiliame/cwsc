import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync, globSync } from 'node:fs'
import { resolve, join } from 'node:path'
import onig from 'vscode-oniguruma'
import tm from 'vscode-textmate'
import { analyze, format } from '../dist/service.mjs'
import { openStudio } from '../src/studio.cjs'

const read = (path) => readFileSync(path, 'utf8')
const counter = resolve('../../contracts/examples/counter/src/Counter.cws')
const source = read(counter)
const options = { insertSpaces: true, tabSize: 2 }
function link(result, offset) {
  const entry = result.links.find((l) => l.from[0] === offset)
  assert(entry, 'Missing definition at ' + offset)
  return entry
}

test('the website grammar tokenizes in VS Code with the same dark theme', async () => {
  const { grammar, themes } = await import('@cwscript/grammar')
  const copy = JSON.parse(read('dist/cwscript.tmLanguage.json'))
  assert.deepEqual(copy, grammar)
  const theme = JSON.parse(read('dist/cwscript-dark.json'))
  assert.deepEqual(theme.tokenColors, themes.dark.tokenColors)
  const wasm = readFileSync(
    createRequire(import.meta.url).resolve('vscode-oniguruma/release/onig.wasm')
  )
  await onig.loadWASM(wasm)
  const registry = new tm.Registry({
    loadGrammar: async () => copy,
    onigLib: Promise.resolve({
      createOnigScanner: (patterns) => new onig.OnigScanner(patterns),
      createOnigString: (input) => new onig.OnigString(input),
    }),
  })
  const lexer = await registry.loadGrammar('source.cwscript')
  const line = 'exec #increment() { $state.count += 1; fail! "test"; }'
  const tokens = Object.fromEntries(
    lexer
      .tokenizeLine(line, tm.INITIAL)
      .tokens.map((t) => [line.slice(t.startIndex, t.endIndex), t.scopes.at(-1)])
  )
  assert.equal(tokens['#increment'], 'entity.name.function.cwscript')
  assert.equal(tokens['$state'], 'constant.language.cwscript')
  assert.equal(tokens['{'], 'punctuation.cwscript')
  assert.equal(tokens['fail!'], 'keyword.fail.cwscript')
  registry.dispose()
})

test('a field and parameter with the same name point to distinct definitions', () => {
  const text = '// 𐐷\r\n' + source
  const result = analyze({ text, file: counter })
  assert.equal(result.files['src/lib.rs'], read('../../packages/compiler/tests/golden/lib.rs.snap'))
  const field = link(result, text.indexOf('count ='))
  const arg = link(result, text.indexOf('count ??'))
  assert.equal(field.to[0], text.indexOf('count: U32'))
  assert.equal(arg.to[0], text.indexOf('count: U32?'))
  assert.match(result.excerpts[field.rust].code, /pub const COUNT: Item<u32>/)
  assert.match(result.excerpts[link(result, text.indexOf('#increment')).rust].code, /COUNT.update/)
  const root = result.symbols[0]
  assert.equal(text.slice(...root.selection), 'Counter')
  assert.equal(root.children[0].children[0].detail, 'U32')
})

test('semantic and syntax diagnostics use UTF-16 columns and suppress crate output', () => {
  const bad = '// 𐐷\r\ncontract C { query #q() { $state.count = 1; } }'
  const result = analyze({ text: bad, file: counter })
  assert.deepEqual(result.files, {})
  const issue = result.diagnostics.find((d) => d.message.includes('Queries cannot modify'))
  assert.equal(issue.line, 2)
  assert.equal(issue.column, bad.split('\n')[1].indexOf('$state') + 1)
  const text = 'contract C { #instantiate() { let s = "𐐷"; $state.count = ; } }'
  const syntax = analyze({ text, file: counter }).diagnostics[0]
  assert.equal(syntax.column, text.lastIndexOf(';') + 1)
  assert.equal(format(text, options), text)
})

test('relative aliases resolve from the importing file, including unsaved edits', () => {
  const file = resolve('../../contracts/examples/lang-features/src/Imports.cws')
  const library = resolve('../../contracts/examples/lang-features/src/ImportsLib.cws')
  const text = read(file)
  const changed = '\n\n' + read(library)
  const result = analyze({ file, text, trusted: true, buffers: [[library, changed]] })
  assert.deepEqual(result.diagnostics, [])
  const alias = link(result, text.indexOf('MyAssetInfo.#'))
  assert.equal(alias.file, library)
  assert.equal(alias.to[0], changed.indexOf('ImpAssetInfo'))
  assert.equal(changed.slice(...alias.to), 'ImpAssetInfo')
  const restricted = analyze({ file, text })
  assert.deepEqual(restricted.dependencies, [])
  assert.match(restricted.diagnostics[0].message, /Cannot resolve local import/)
})

test('installed package parents use the CLI lockfile and expose real declarations', () => {
  const { archive, sha256 } = JSON.parse(read('../../packages/registry/catalog.json')).find(
    (r) => r.archive.name === 'ownership'
  )
  const { files, ...metadata } = archive
  const dependencies = { ownership: '^' + archive.version }
  mkdirSync('../.cache', { recursive: true })
  const project = mkdtempSync(resolve('../.cache/installed-'))
  const save = (name, object) =>
    writeFileSync(join(project, name), JSON.stringify(object, null, 2) + '\n')
  mkdirSync(join(project, 'packages/.cwsc'), { recursive: true })
  save('cwsproject.json', { name: 'test', version: '0.1.0', dependencies })
  save('cws.lock', { format: 1, dependencies, packages: [{ ...metadata, sha256 }] })
  save('packages/.cwsc/' + sha256 + '.json', archive)
  const text = files['example.cws']
  const file = join(project, 'src/Example.cws')
  const result = analyze({ file, text, trusted: true })
  assert.deepEqual(result.diagnostics, [])
  const def = link(result, text.indexOf('owner {'))
  assert.equal(result.modules.get(def.file).slice(...def.to), 'owner')
  assert.match(result.files['src/lib.rs'], /OWNER/)
})

test('overrides, local shadowing and interface bodies have separate scopes', () => {
  const file = resolve('../../contracts/examples/lang-features/src/Inheritance.cws')
  const text = read(file)
  const result = analyze({ file, text, trusted: true })
  assert.equal(
    link(result, text.lastIndexOf('base_value =')).to[0],
    text.indexOf('base_value: U32')
  )
  assert.equal(link(result, text.indexOf('calls ==')).to[0], text.indexOf('calls ='))
  assert.equal(link(result, text.indexOf('step()')).rust, undefined)
  assert.equal(link(result, text.lastIndexOf('step()')).rust, 'fn step')
  assert.equal(link(result, text.indexOf('#advance()')).rust, undefined)
})

test('a shadowing initializer sees the earlier local, later reads see the new local', () => {
  const text = 'contract C { #instantiate() { let x = 1; let x = x + 1; let y = x; } }'
  const result = analyze({ text, file: counter })
  assert.equal(link(result, text.indexOf('x +')).to[0], text.indexOf('x ='))
  assert.equal(link(result, text.lastIndexOf('x;')).to[0], text.lastIndexOf('x ='))
})

test('multiline comments, literals, CRLF and tabs survive indentation', () => {
  const lines = [
    'contract Note {',
    '/* {',
    '   keep  } */',
    '#instantiate() {',
    'let s = "a } b"; // {',
    '}',
    '}',
  ]
  const text = lines.join('\r\n')
  const result = format(text, { insertSpaces: false, tabSize: 4 })
  assert.equal(
    result,
    lines.map((line, i) => '\t'.repeat([0, 1, 0, 1, 2, 1, 0][i]) + line).join('\r\n')
  )
})

test('Studio opens only after confirmation and preserves literal # and %', async () => {
  const text = source + '// ?%#&=+ 𐐷\n'
  const opened = []
  const window = { showInformationMessage: async () => undefined }
  const env = { openExternal: async (target) => opened.push(target) }
  await openStudio(text, { window, env })
  assert.equal(opened.length, 0)
  window.showInformationMessage = async (_message, options, action) => {
    assert(options.modal)
    return action
  }
  await openStudio(text, { window, env })
  assert.equal(opened.length, 1)
  const url = new URL(opened[0])
  assert.equal(url.origin + url.pathname, 'https://cwscript.com/studio/')
  assert.equal(url.search, '')
  assert.equal(url.hash.slice(0, 6), '#code=')
  assert.equal(decodeURIComponent(url.hash.slice(6)), text)
})

test('all examples compile with project settings and reindent without changing Rust', () => {
  const files = globSync('../../contracts/examples/*/src/**/*.cws').map((path) => resolve(path))
  let crates = 0,
    warnings = 0
  for (const file of files) {
    const text = read(file)
    const result = analyze({ file, text, trusted: true })
    assert(!result.diagnostics.some((d) => d.severity === 'error'), file)
    if (result.name) crates++
    warnings += result.diagnostics.filter((d) => d.severity === 'warning' && !d.code).length
    const formatted = format(text, options)
    assert.equal(format(formatted, options), formatted, file)
    if (formatted !== text) {
      assert.deepEqual(analyze({ file, text: formatted, trusted: true }).files, result.files, file)
    }
  }
  assert.deepEqual([files.length, crates, warnings], [35, 33, 6])
})

test('lint warnings use editor columns and leave Rust previews available', () => {
  const text = 'contract C { #instantiate() { let s = "𐐷"; let a = Addr.unchecked(s); } }'
  const result = analyze({ file: counter, text })
  const issue = result.diagnostics.find((d) => d.code === 'unchecked-address')
  assert.equal(issue.column, text.indexOf('Addr') + 1)
  assert.equal(issue.severity, 'warning')
  assert(result.files['src/lib.rs'])
  assert.match(format(text, options), /\n    let a = Addr/)
})
