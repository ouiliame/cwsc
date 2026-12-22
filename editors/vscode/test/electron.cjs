const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vscode = require('vscode')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

exports.run = async () => {
  const project = vscode.workspace.workspaceFolders[0].uri.fsPath
  const doc = await vscode.workspace.openTextDocument(join(project, 'src/Counter.cws'))
  const editor = await vscode.window.showTextDocument(doc)
  const command = vscode.commands.executeCommand
  const source = doc.getText()
  assert.equal(doc.languageId, 'cwscript')
  const extension = vscode.extensions.getExtension('ouiliame.cwscript')
  await extension.activate()
  assert((await vscode.commands.getCommands()).includes('cwscript.studio'))
  const at = (text) => doc.positionAt(source.indexOf(text))
  const workbench = vscode.workspace.getConfiguration('workbench')
  assert.equal(workbench.get('colorTheme'), 'CWScript Dark')
  assert.equal(workbench.get('iconTheme'), 'cwscript')
  const symbols = await command('vscode.executeDocumentSymbolProvider', doc.uri)
  assert.equal(symbols[0]?.name, 'Counter')
  assert.deepEqual(
    symbols[0].children[0].children.map((item) => item.name),
    ['count', 'owner']
  )
  const hover = await command('vscode.executeHoverProvider', doc.uri, at('#increment'))
  assert.match(hover[0].contents[0].value, /exec_increment_impl/)
  const def = await command('vscode.executeDefinitionProvider', doc.uri, at('count +='))
  assert.equal(def[0].range.start.line, 2)
  assert.deepEqual(await command('cwscript.check'), [])
  const pos = at('#increment')
  editor.selection = new vscode.Selection(pos, pos)
  if (process.env.CWS_SCREENSHOT) {
    await command('outline.focus')
    await pause(500)
    await command('workbench.action.focusActiveEditorGroup')
    await command('editor.action.showHover')
    await pause(1700)
    const capture = (file) =>
      require('node:child_process').execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'x11grab',
        '-draw_mouse',
        '0',
        '-i',
        process.env.DISPLAY,
        '-frames:v',
        '1',
        file,
      ])
    capture(process.env.CWS_SCREENSHOT)
    if (process.env.CWS_TREE_SCREENSHOT) {
      await command('editor.action.hideHover')
      await command('workbench.action.toggleSidebarVisibility')
      const grammar = join(__dirname, '../../tree-sitter')
      const output = require('node:child_process').execFileSync(
        require.resolve('tree-sitter-cli/cli.js', { paths: [grammar] }),
        ['parse', '--no-ranges', doc.fileName],
        { cwd: grammar, encoding: 'utf8', stdio: 'pipe' }
      )
      const tree = join(project, 'Counter.tree')
      require('node:fs').writeFileSync(tree, output)
      await vscode.window.showTextDocument(
        await vscode.workspace.openTextDocument(tree),
        vscode.ViewColumn.Beside
      )
      await pause(1300)
      capture(process.env.CWS_TREE_SCREENSHOT)
      await command('workbench.action.closeActiveEditor')
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.One)
    }
  }
  const built = await command('cwscript.build')
  assert.equal(built.fsPath, join(project, 'build/counter/src/lib.rs'))
  assert.equal(
    readFileSync(built.fsPath, 'utf8'),
    readFileSync(join(__dirname, '../../../packages/compiler/tests/golden/lib.rs.snap'), 'utf8')
  )
  await editor.edit((edit) => edit.delete(new vscode.Range(2, 0, 2, 3)))
  const changes = await command('vscode.executeFormatDocumentProvider', doc.uri, {
    insertSpaces: true,
    tabSize: 2,
  })
  const workspaceEdit = new vscode.WorkspaceEdit()
  workspaceEdit.set(doc.uri, changes)
  await vscode.workspace.applyEdit(workspaceEdit)
  assert.equal(doc.getText(), source)
  const query = at('return $state.count;').line
  await editor.edit((edit) => edit.replace(doc.lineAt(query).range, '    $state.count = 1;'))
  const issues = () => vscode.languages.getDiagnostics(doc.uri).filter((d) => d.source === 'cwsc')
  for (let i = 0; i < 60 && !issues().length; i++) await pause(100)
  assert.match(issues()[0]?.message, /Queries cannot modify/)
  assert.equal(issues()[0].range.start.line, query)
  await editor.edit((edit) =>
    edit.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), source)
  )
  for (let i = 0; i < 60 && issues().length; i++) await pause(100)
  assert.equal(issues().length, 0)
  const imports = vscode.Uri.file(join(project, 'src/Imports.cws'))
  const lib = vscode.Uri.file(join(project, 'src/ImportsLib.cws'))
  for (const uri of [lib, imports]) {
    const original = join(
      __dirname,
      '../../../contracts/examples/lang-features/src',
      require('node:path').basename(uri.fsPath)
    )
    await vscode.workspace.fs.writeFile(uri, readFileSync(original))
  }
  const other = await vscode.workspace.openTextDocument(imports)
  const alias = other.positionAt(other.getText().indexOf('MyAssetInfo.#'))
  const definitions = await command('vscode.executeDefinitionProvider', imports, alias)
  assert.equal(definitions[0].uri.toString(), lib.toString())
  const library = await vscode.workspace.openTextDocument(lib)
  assert.equal(library.getText(definitions[0].range), 'ImpAssetInfo')
  console.log('CWScript Electron providers and commands passed')
}
