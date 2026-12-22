import { readFileSync, existsSync } from 'node:fs'
import { isAbsolute, dirname, join, relative, resolve, sep } from 'node:path'
import { parentPort } from 'node:worker_threads'
import { compileFile, parse } from '../../../packages/compiler/src/compiler'
import { resolveFileImport } from '../../../packages/compiler/src/util/paths'
import { installedPackages } from '../../../packages/compiler/src/cli/packages'
import { packageLinker } from '../../../packages/registry/link'
import { CWScriptProject } from '../../../packages/compiler/src/projects'
import { outline, navigation, rustExcerpts } from './symbols.mjs'
import { format } from './format.mjs'
import { lintAst } from '../../../packages/lint/index'

function projectFor(file) {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const config = join(dir, 'cwsproject.json')
    if (existsSync(config)) {
      const project = new CWScriptProject(dir, JSON.parse(readFileSync(config, 'utf8')))
      const source = relative(project.sourceDir, file)
      if (source.startsWith('..' + sep) || resolve(project.sourceDir, source) !== file) return
      return { project, source: source.split(sep).join('/') }
    }
    if (dirname(dir) === dir) return
  }
}

export function analyze({ text, file, trusted = false, buffers = [] }) {
  const owner = trusted ? projectFor(file) : undefined
  const project = owner?.project
  const open = new Map(buffers)
  const units = new Map()
  let packages
  const linkPackages = packageLinker((name, transitive) => {
    if (!project || (!transitive && !Object.hasOwn(project.config.dependencies ?? {}, name))) return
    packages ??= installedPackages(project.projectRoot)
    return packages.get(name)
  }, units)
  function load(path, source) {
    if (units.has(path)) return units.get(path)
    const unit = parse(source ?? open.get(path) ?? readFileSync(path, 'utf8'), path)
    units.set(path, unit)
    linkPackages(unit)
    if (trusted) {
      for (const stmt of unit.ast.stmts.toArray()) {
        if (stmt.$kind !== 'ImportStmt') continue
        const spec = stmt.src.value.slice(1, -1)
        if (!spec.startsWith('.') || !spec.endsWith('.cws')) continue
        const dep = resolveFileImport(path, spec)
        if (open.has(dep) || existsSync(dep)) unit.imports.set(spec, load(dep))
      }
    }
    return unit
  }

  const target = load(file, text)
  const symbols = outline(target)
  const links = navigation(target, units)
  const result = compileFile(target, target.imports, {
    library: !!project,
    allowPlaceholders: project?.config.cwsc?.allowPlaceholders?.includes(owner.source),
  })
  if (!result.diagnostics.some((d) => d.severity === 'error'))
    result.diagnostics.push(...lintAst(target.ast))
  // The compiler uses ANTLR columns for parser and composition errors, and
  // TextView absolute source indices for validator diagnostics.
  for (const [i, issue] of result.diagnostics.entries()) {
    const unit = units.get(issue.file ?? file) ?? target
    const source = unit.sourceText.text
    const lines = unit.sourceText.textLines
    const raw = target.diagnostics[i]
    if (raw && !raw.source?.includes('antlr') && /[\u{10000}-\u{10ffff}]/u.test(source)) {
      const offset = unit.sourceText.lc.indexForLocation({
        line: issue.line - 1,
        column: issue.column - 1,
      })
      const prefix = Array.from(source).slice(0, offset).join('').split('\n')
      issue.line = prefix.length
      issue.column = prefix.at(-1).length + 1
    } else {
      issue.column =
        Array.from(lines[issue.line - 1] ?? '')
          .slice(0, issue.column - 1)
          .join('').length + 1
    }
  }
  const excerpts = rustExcerpts(result.files['src/lib.rs'])
  const buildDir = project?.buildDir ?? join(dirname(file), 'build')
  const dependencies = [...units.keys()].slice(1)
  const modules = new Map(
    dependencies
      .filter((path) => !isAbsolute(path))
      .map((path) => [path, units.get(path).sourceText.text])
  )
  return { ...result, symbols, links, excerpts, buildDir, dependencies, modules }
}

export { format }
parentPort?.on('message', ({ id, request }) => {
  try {
    const result = request.options ? format(request.text, request.options) : analyze(request)
    parentPort.postMessage({ id, result })
  } catch (error) {
    parentPort.postMessage({ id, error: error.message })
  }
})
