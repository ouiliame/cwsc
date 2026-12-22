import { dirname } from 'node:path'
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { grammar, themes } from '@cwscript/grammar'
import { createRequire } from 'node:module'

const read = (file) => readFileSync(file, 'utf8')
const json = (file, data) => writeFileSync('dist/' + file, JSON.stringify(data, null, 2) + '\n')
mkdirSync('dist', { recursive: true })

json('cwscript.tmLanguage.json', grammar)
const palette = read('../../packages/brand/tokens.css').split('[data-theme="light"]')[0]
const color = (key) => {
  const m = palette.match(new RegExp('--cws-' + key + ':\\s*(#[0-9a-f]+);', 'i'))
  if (!m) throw Error('Missing brand color ' + key)
  return m[1]
}
const page = color('page'),
  code = color('code'),
  line = color('line')
const text = color('text'),
  orange = color('orange'),
  muted = color('muted')
json('cwscript-dark.json', {
  ...themes.dark,
  name: 'CWScript Dark',
  colors: {
    ...themes.dark.colors,
    foreground: text,
    focusBorder: orange,
    descriptionForeground: muted,
    'editorCursor.foreground': orange,
    'editor.lineHighlightBackground': '#303030',
    'editor.selectionBackground': '#455467',
    'editorLineNumber.foreground': '#929292',
    'editorLineNumber.activeForeground': text,
    'editorIndentGuide.background1': line,
    'editorWidget.background': page,
    'editorWidget.border': line,
    'editorHoverWidget.background': page,
    'editorHoverWidget.border': line,
    'textCodeBlock.background': code,
    'activityBar.background': page,
    'activityBar.border': line,
    'activityBar.activeBorder': orange,
    'activityBar.foreground': text,
    'activityBarBadge.background': orange,
    'activityBarBadge.foreground': page,
    'sideBar.background': page,
    'sideBar.border': line,
    'sideBarSectionHeader.background': code,
    'titleBar.activeBackground': page,
    'titleBar.activeForeground': text,
    'titleBar.border': line,
    'editorGroupHeader.tabsBackground': page,
    'tab.activeBorderTop': orange,
    'tab.activeBackground': code,
    'tab.inactiveBackground': page,
    'tab.border': line,
    'tab.activeForeground': text,
    'panel.background': page,
    'panel.border': line,
    'panelTitle.activeBorder': orange,
    'statusBar.background': page,
    'statusBar.foreground': text,
    'statusBar.border': line,
    'statusBar.noFolderBackground': page,
    'statusBar.debuggingBackground': code,
    'list.activeSelectionBackground': '#414141',
    'list.hoverBackground': line,
    'list.highlightForeground': orange,
    'input.background': code,
    'input.border': line,
    'button.background': orange,
    'button.foreground': page,
    'button.hoverBackground': '#ff9944',
    'progressBar.background': orange,
    'textLink.foreground': color('property'),
    'editorError.foreground': color('fail-aa'),
    'editorWarning.foreground': color('operator'),
  },
})
for (const file of ['cws_source.svg', 'cwsproject.svg', 'cwsfile.svg']) {
  copyFileSync('../../packages/brand/original/' + file, 'dist/' + file)
}
copyFileSync('../../packages/brand/favicon-180.png', 'dist/cwscript.png')

// Keep rustfmt's binary beside the worker. Its npm entry uses CommonJS __dirname.
const { metafile } = await build({
  entryPoints: ['src/service.mjs'],
  outfile: 'dist/service.mjs',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  metafile: true,
  banner: {
    js: "import {createRequire} from 'node:module'; const require = createRequire(import.meta.url);",
  },
  inject: ['src/semver.mjs'],
  plugins: [
    {
      name: 'rustfmt-location',
      setup(builder) {
        builder.onResolve({ filter: /^@dprint\/rustfmt$/ }, () => ({
          path: './rustfmt.cjs',
          external: true,
        }))
      },
    },
  ],
})
const resolveHere = createRequire(import.meta.url)
copyFileSync(resolveHere.resolve('@dprint/rustfmt/plugin.wasm'), 'dist/plugin.wasm')
copyFileSync(resolveHere.resolve('@dprint/rustfmt'), 'dist/rustfmt.cjs')
// Fail a build if a new bundled dependency needs a notice.
const packages = new Map([['@dprint/rustfmt', dirname(resolveHere.resolve('@dprint/rustfmt')) + '/']])
for (const file of Object.keys(metafile.inputs)) {
  const pkg = file.match(/^(.*node_modules\/((?:@[^/]+\/)?[^/]+)\/)/)
  if (pkg) packages.set(pkg[2], pkg[1])
}
const notices = []
for (const [pkg, folder] of [...packages].sort()) {
  const { version } = JSON.parse(read(folder + 'package.json'))
  const license =
    pkg === '@dprint/rustfmt'
      ? 'rustfmt-LICENSE'
      : folder + (pkg === 'vscode-languageserver-types' ? 'License.txt' : 'LICENSE')
  // Keep the copyright owner and full license terms. Omit contact addresses.
  const terms = read(license).trim().replace(/ <[^<>\s]+@[^<>\s]+>/g, '')
  notices.push(pkg + ' ' + version + '\n\n' + terms)
}
writeFileSync('dist/NOTICE.txt', notices.join('\n\n') + '\n')
