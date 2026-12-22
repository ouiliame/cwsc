const vscode = require('vscode')
const { Worker } = require('node:worker_threads')
const { join, dirname } = require('node:path')
const { lstat, mkdir, writeFile } = require('node:fs/promises')
const { openStudio } = require('./studio.cjs')
const { workspace, window, languages, commands, Uri } = vscode

function compiler(context) {
  const pending = new Map()
  let worker,
    serial = 0
  context.subscriptions.push({ dispose: () => worker?.terminate() })
  return (request) =>
    new Promise((resolve, reject) => {
      if (!worker) {
        const instance = (worker = new Worker(context.asAbsolutePath('dist/service.mjs')))
        instance.on('message', ({ id, result, error }) => {
          const call = pending.get(id)
          pending.delete(id)
          if (error) call.reject(Error(error))
          else call.resolve(result)
        })
        const fail = (error) => {
          if (worker !== instance) return
          worker = undefined
          for (const call of pending.values()) call.reject(error)
          pending.clear()
        }
        instance.on('error', fail)
        instance.on('exit', () => fail(Error('Compiler worker stopped')))
      }
      pending.set(++serial, { resolve, reject })
      worker.postMessage({ id: serial, request })
    })
}

const range = (doc, [start, end]) => new vscode.Range(doc.positionAt(start), doc.positionAt(end))
function symbol(doc, item) {
  const result = new vscode.DocumentSymbol(
    item.name,
    item.detail,
    vscode.SymbolKind[item.kind],
    range(doc, item.range),
    range(doc, item.selection)
  )
  result.children = item.children.map((child) => symbol(doc, child))
  return result
}
function diagnostic(doc, issue) {
  const point = doc.validatePosition(new vscode.Position(issue.line - 1, issue.column - 1))
  const where =
    doc.getWordRangeAtPosition(point) ??
    doc.validateRange(new vscode.Range(point, point.translate(0, 1)))
  const severity = { error: 0, warning: 1, info: 2, hint: 3 }[issue.severity]
  const result = new vscode.Diagnostic(where, issue.message, severity)
  result.source = 'cwsc'
  if (issue.code) result.code = issue.code
  return result
}
const isSource = (doc) => doc.languageId === 'cwscript' && doc.uri.scheme !== 'cwscript-package'
const onDisk = (doc) => doc.uri.scheme === 'file'
const errors = (result) => result.diagnostics.some((issue) => issue.severity === 'error')

async function build(result) {
  if (!workspace.isTrusted) throw Error('Building a Rust crate requires a trusted workspace.')
  if (!result.name) throw Error('This file has no contract to build.')
  const dir = join(result.buildDir, result.name)
  const files = Object.entries(result.files).map(([name, text]) => [join(dir, name), text])
  const existing = []
  for (const [path] of files) {
    if (workspace.textDocuments.some((doc) => doc.isDirty && doc.uri.fsPath === path)) {
      throw Error('Save changes to ' + path + ' before rebuilding.')
    }
    try {
      const stat = await lstat(path)
      if (!stat.isFile()) throw Error('Cannot replace ' + path)
      existing.push(path)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  if (existing.length) {
    const answer = await window.showWarningMessage(
      'Replace generated Rust files?',
      {
        modal: true,
        detail: existing.join('\n'),
      },
      'Replace'
    )
    if (!answer) return
  }
  for (const [path, text] of files) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, text, { flag: existing.includes(path) ? 'w' : 'wx' })
  }
  const uri = Uri.file(join(dir, 'src/lib.rs'))
  await window.showTextDocument(uri, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true })
  return uri
}

function activate(context) {
  const use = (value) => context.subscriptions.push(value)
  const run = compiler(context)
  const problems = languages.createDiagnosticCollection('cwscript')
  const cache = new Map(),
    timers = new Map()
  use(problems)
  // Installed packages live inside checked archives. Present them read-only
  // without interpreting their virtual module IDs as local filenames.
  const modules = new Map()
  use(
    workspace.registerTextDocumentContentProvider('cwscript-package', {
      provideTextDocumentContent: (uri) => modules.get(uri.toString()),
    })
  )
  function sourceUri(result, file) {
    if (!result.modules.has(file)) return Uri.file(file)
    const source = result.modules.get(file)
    const revision = require('node:crypto').createHash('sha256').update(source).digest('hex')
    const uri = Uri.from({ scheme: 'cwscript-package', path: '/' + file, query: revision })
    modules.set(uri.toString(), source)
    return uri
  }
  use({
    dispose() {
      for (const timer of timers.values()) clearTimeout(timer)
    },
  })

  function analyze(doc, force = false) {
    if (cache.has(doc) && !force) return cache.get(doc).promise
    clearTimeout(timers.get(doc))
    timers.delete(doc)
    const trusted = workspace.isTrusted && onDisk(doc)
    const entry = {}
    cache.set(doc, entry)
    entry.promise = run({
      text: doc.getText(),
      file: doc.fileName,
      trusted,
      buffers: trusted
        ? workspace.textDocuments
            .filter((d) => isSource(d) && onDisk(d) && d !== doc)
            .map((d) => [d.fileName, d.getText()])
        : [],
    })
      .then(async (result) => {
        if (cache.get(doc) !== entry || doc.isClosed) return
        entry.dependencies = result.dependencies
        entry.unresolved = result.diagnostics.some((d) =>
          d.message.includes('Cannot resolve local import')
        )
        const issues = []
        for (const issue of result.diagnostics) {
          if (issue.file && issue.file !== doc.fileName) {
            const link = result.links.find((l) => l.file === issue.file)
            const origin = await workspace.openTextDocument(sourceUri(result, issue.file))
            const message = diagnostic(doc, { ...issue, line: 1, column: 1 })
            if (link) message.range = range(doc, link.from)
            message.relatedInformation = [
              new vscode.DiagnosticRelatedInformation(
                new vscode.Location(origin.uri, diagnostic(origin, issue).range),
                issue.message
              ),
            ]
            issues.push(message)
          } else issues.push(diagnostic(doc, issue))
        }
        if (cache.get(doc) !== entry || doc.isClosed) return
        problems.set(doc.uri, issues)
        return result
      })
      .catch((error) => {
        if (cache.get(doc) !== entry || doc.isClosed) return
        problems.set(doc.uri, [
          diagnostic(doc, { line: 1, column: 1, severity: 'error', message: error.message }),
        ])
      })
    return entry.promise
  }

  function schedule(doc) {
    cache.delete(doc)
    clearTimeout(timers.get(doc))
    timers.set(
      doc,
      setTimeout(() => analyze(doc), 250)
    )
  }
  function refresh(doc) {
    if (!isSource(doc)) return
    if (!doc.isClosed) schedule(doc)
    for (const [other, entry] of cache) {
      if (!entry.dependencies || entry.dependencies.includes(doc.fileName)) schedule(other)
    }
  }
  const watcher = workspace.createFileSystemWatcher('**/{cwsproject.json,cws.lock,*.cws}')
  use(watcher)
  function changed(uri) {
    const config = !uri.fsPath.endsWith('.cws')
    for (const [doc, entry] of cache) {
      if (config || entry.dependencies?.includes(uri.fsPath) || entry.unresolved) schedule(doc)
    }
  }
  use(watcher.onDidChange(changed))
  use(watcher.onDidCreate(changed))
  use(watcher.onDidDelete(changed))
  use(
    workspace.onDidOpenTextDocument((doc) => {
      if (isSource(doc)) schedule(doc)
    })
  )
  use(
    workspace.onDidChangeTextDocument(({ document, contentChanges }) => {
      if (contentChanges.length) refresh(document)
    })
  )
  use(
    workspace.onDidCloseTextDocument((doc) => {
      if (!isSource(doc)) return
      clearTimeout(timers.get(doc))
      timers.delete(doc)
      cache.delete(doc)
      problems.delete(doc.uri)
      refresh(doc)
    })
  )
  use(
    workspace.onDidGrantWorkspaceTrust(() =>
      workspace.textDocuments.filter(isSource).forEach(schedule)
    )
  )
  workspace.textDocuments.filter(isSource).forEach(schedule)

  const selector = [
    { language: 'cwscript', scheme: 'file' },
    { language: 'cwscript', scheme: 'untitled' },
  ]
  use(
    languages.registerDocumentSymbolProvider(selector, {
      async provideDocumentSymbols(doc) {
        return (await analyze(doc))?.symbols.map((item) => symbol(doc, item))
      },
    })
  )
  async function locate(doc, position) {
    const result = await analyze(doc)
    const offset = doc.offsetAt(position)
    const link = result?.links.find(({ from: [a, b] }) => a <= offset && offset < b)
    if (link) return { link, result, excerpt: result.excerpts[link.rust] }
  }
  use(
    languages.registerDefinitionProvider(selector, {
      async provideDefinition(doc, position) {
        const found = await locate(doc, position)
        if (!found) return
        const { file, to } = found.link
        const target =
          file === doc.fileName
            ? doc
            : await workspace.openTextDocument(sourceUri(found.result, file))
        return new vscode.Location(target.uri, range(target, to))
      },
    })
  )
  use(
    languages.registerHoverProvider(selector, {
      async provideHover(doc, position) {
        const found = await locate(doc, position)
        if (!found?.link.header) return
        const { link, excerpt } = found
        const md = new vscode.MarkdownString().appendCodeblock(link.header, 'cwscript')
        if (excerpt) {
          md.appendMarkdown(
            '\n\n**Generated Rust** · `src/lib.rs:' + excerpt.line + '` · CosmWasm 1.5\n\n'
          )
          md.appendCodeblock(excerpt.code, 'rust')
        }
        return new vscode.Hover(md, range(doc, link.from))
      },
    })
  )
  use(
    languages.registerDocumentFormattingEditProvider(selector, {
      async provideDocumentFormattingEdits(doc, options) {
        const text = doc.getText(),
          version = doc.version
        const formatted = await run({ text, options })
        if (doc.version !== version || text === formatted) return []
        return [vscode.TextEdit.replace(range(doc, [0, text.length]), formatted)]
      },
    })
  )
  for (const name of ['check', 'build', 'studio']) {
    use(
      commands.registerCommand('cwscript.' + name, async () => {
        const doc = window.activeTextEditor?.document
        if (!doc || !isSource(doc)) return
        try {
          if (name === 'studio') {
            await openStudio(doc.getText(), vscode)
            return
          }
          const result = await analyze(doc, true)
          if (!result || errors(result)) {
            await commands.executeCommand('workbench.actions.view.problems')
            return
          }
          if (name === 'build') {
            if (!onDisk(doc)) throw Error('Save the contract before building.')
            return await build(result)
          }
          const count = result.diagnostics.length
          window.setStatusBarMessage(
            count ? 'CWScript checked with ' + count + ' diagnostic(s)' : 'CWScript check passed',
            5000
          )
          if (count) await commands.executeCommand('workbench.actions.view.problems')
          return result.diagnostics
        } catch (error) {
          window.showErrorMessage('CWScript: ' + error.message)
        }
      })
    )
  }
}
module.exports = { activate }
