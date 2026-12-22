import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runTests } from '@vscode/test-electron'
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'

// Keep VS Code itself outside the extension. Development mode previews
// the first theme under that path, including any nested VS Code themes.
const work = resolve('../.cache/vscode')
mkdirSync(work, { recursive: true })
let extension = resolve('.')
if (process.argv.includes('--vsix')) {
  const extracted = mkdtempSync(join(work, 'artifact-'))
  execFileSync('unzip', ['-q', 'cwscript.vsix', '-d', extracted])
  extension = join(extracted, 'extension')
  const read = file => readFileSync(join(extension, file), 'utf8')
  assert.match(read('readme.md'), /editors\/vscode\/screenshot\.png/)
  const notices = read('dist/NOTICE.txt')
  assert.match(notices, /Rebecca Turner/)
  assert.doesNotMatch(notices, /[\w.+-]+@[\w.-]+\.[a-z]+/i)
  assert.match(read('LICENSE.txt'), /William Chen/)
}
const profile = mkdtempSync(join(work, 'profile-'))
const project = join(mkdtempSync(join(work, 'fixture-')), 'counter')
mkdirSync(join(project, 'src'), { recursive: true })
cpSync('../../contracts/examples/counter/src/Counter.cws', join(project, 'src/Counter.cws'))
cpSync('../../contracts/examples/counter/cwsproject.json', join(project, 'cwsproject.json'))
mkdirSync(join(profile, 'User'))
writeFileSync(
  join(profile, 'User/settings.json'),
  JSON.stringify({
    'workbench.colorTheme': 'CWScript Dark',
    'workbench.iconTheme': 'cwscript',
    'workbench.startupEditor': 'none',
    'workbench.tips.enabled': false,
    'git.enabled': false,
    'telemetry.telemetryLevel': 'off',
    'update.mode': 'none',
    'extensions.autoUpdate': false,
    'editor.fontFamily': 'Berkeley Mono, DejaVu Sans Mono, monospace',
    'editor.fontSize': 15,
    'editor.lineHeight': 21,
    'editor.minimap.enabled': false,
    'editor.stickyScroll.enabled': false,
    'editor.bracketPairColorization.enabled': false,
    'editor.guides.indentation': false,
    'editor.hover.above': false,
    'window.title': 'CWScript',
    'window.menuBarVisibility': 'hidden',
    'window.commandCenter': false,
    'window.titleBarStyle': 'custom',
    'window.newWindowDimensions': 'maximized',
    'explorer.compactFolders': false,
    'explorer.openEditors.visible': 0,
    'files.exclude': { build: true },
    'security.workspace.trust.enabled': false,
  })
)
await runTests({
  version: '1.100.3',
  cachePath: work,
  extensionDevelopmentPath: extension,
  extensionTestsPath: resolve('test/electron.cjs'),
  launchArgs: [
    '--password-store=basic',
    '--disable-gpu',
    '--disable-workspace-trust',
    '--disable-telemetry',
    '--skip-release-notes',
    '--skip-welcome',
    '--user-data-dir=' + profile,
    project,
  ],
})
