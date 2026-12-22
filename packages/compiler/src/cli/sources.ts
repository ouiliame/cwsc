import { stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { readFile } from '../util/filesystem';
import { parse } from '../compiler';
import { CWScriptProject } from '../projects';
import { resolveFileImport } from '../util/paths';
import { installedPackages } from './packages';
import { packageLinker } from '../../../registry/link';

// All CLI consumers share the compiler's project paths, local imports and lockfile.
export async function inputSources(input: string) {
  const path = resolve(input);
  const directory = (await stat(path)).isDirectory();
  const configPath = directory ? join(path, 'cwsproject.json') : path;
  const project =
    directory || basename(path) === 'cwsproject.json'
      ? await CWScriptProject.fromConfigFile(configPath)
      : null;
  if (!project && !path.endsWith('.cws'))
    throw new Error('Expected a .cws file or a project');
  const files = project ? (await project.getSourceFiles()).sort() : [path];
  const parentConfig = join(dirname(path), '..', 'cwsproject.json');
  const siblingProject =
    !project &&
    basename(dirname(path)) === 'src' &&
    (await Bun.file(parentConfig).exists())
      ? await CWScriptProject.fromConfigFile(parentConfig)
      : null;
  const buildDir =
    project?.buildDir ??
    (siblingProject?.sourceDir === dirname(path)
      ? siblingProject.buildDir
      : join(dirname(path), 'build'));
  if (!files.length) throw new Error('No CWScript sources found in ' + input);

  const owner = project ?? siblingProject;
  const sources = new Map<string, ReturnType<typeof parse>>();
  let installed: ReturnType<typeof installedPackages> | undefined;
  const linkPackages = packageLinker((name, dependency) => {
    if (
      !owner ||
      (!dependency && !Object.hasOwn(owner.config.dependencies ?? {}, name))
    )
      return;
    installed ??= installedPackages(owner.projectRoot);
    return installed.get(name);
  }, sources);
  async function load(file: string): Promise<ReturnType<typeof parse>> {
    const existing = sources.get(file);
    if (existing) return existing;
    const source = parse(await readFile(file), file);
    // Register before following edges so an import cycle terminates.
    sources.set(file, source);
    linkPackages(source);
    for (const statement of source.ast.stmts.toArray()) {
      if (statement.$kind !== 'ImportStmt') continue;
      const specifier = statement.src.value.slice(1, -1);
      if (!specifier.startsWith('.') || !specifier.endsWith('.cws')) continue;
      const imported = resolveFileImport(file, specifier);
      if (await Bun.file(imported).exists())
        source.imports.set(specifier, await load(imported));
    }

    return source;
  }

  return { files, owner, project, sources, buildDir, load };
}
