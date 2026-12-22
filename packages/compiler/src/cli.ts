#!/usr/bin/env bun
import { mkdir, stat } from 'node:fs/promises';
import { readFile, writeFile } from './util/filesystem';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { version } from '../package.json';
import counter from '../../../contracts/examples/counter/src/Counter.cws' with { type: 'text' };
import { compileFile, parse, type Issue } from './compiler';
import { CWScriptProject } from './projects';
import { resolveFileImport } from './util/paths';
import {
  commands,
  installedPackages,
  packageCommand,
  packageError,
  packageHelp,
} from './cli/packages';
import { packageLinker } from '../../registry/link';

const help = `cwsc ${version}  |  CWScript for CosmWasm 1.5

Usage
  cwsc new <directory>       Create a Counter project
  cwsc check [file|project]  Report CWScript diagnostics without writing files
  cwsc build [file|project]  Generate Rust crates and print their manifest paths
  cwsc --version             Print the compiler version

${packageHelp}

With no input, check and build use cwsproject.json in the current directory.
Run cargo check --manifest-path <Cargo.toml> to type-check the Rust output.`;

async function scaffold(dir: string) {
  await mkdir(dir); // Never replace an existing project.
  const config = { name: basename(resolve(dir)), version: '0.1.0' };
  await writeFile(
    join(dir, 'cwsproject.json'),
    JSON.stringify(config, null, 2) + '\n'
  );
  await writeFile(join(dir, 'src/Counter.cws'), counter);
  await writeFile(join(dir, '.gitignore'), '/build/\n/packages/.cwsc/\n');
  console.log(`Created ${join(dir, 'src/Counter.cws')}`);
}

function printIssue(file: string, text: string, issue: Issue) {
  const { line, column, severity, message } = issue;
  console.error(
    `${relative('.', file)}:${line}:${column}: ${severity}: ${message}`
  );
  if (severity === 'error') {
    const source = text.split(/\r?\n/)[line - 1] ?? '';
    console.error(source);
    console.error(source.slice(0, column - 1).replace(/[^\t]/g, ' ') + '^');
  }
}

async function run(input: string, write: boolean) {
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

  const partialSources = new Set(owner?.config.cwsc?.allowPlaceholders);
  const output = new Map<string, Record<string, string>>();
  let failed = false;
  for (const file of files) {
    const source = await load(file);
    const result = compileFile(source, source.imports, {
      library: !!project,
      allowPlaceholders:
        !!owner &&
        partialSources.has(
          relative(owner.sourceDir, file).split(sep).join('/')
        ),
    });
    for (const d of result.diagnostics) {
      const origin = d.file ? (sources.get(d.file) ?? source) : source;
      printIssue(origin.file, origin.sourceText.text, d);
      if (d.severity === 'error') failed = true;
    }
    if (result.name) {
      if (output.has(result.name)) {
        printIssue(file, source.sourceText.text, {
          severity: 'error',
          message: `Duplicate output crate '${result.name}'`,
          line: 1,
          column: 1,
        });
        failed = true;
        continue;
      }
      output.set(result.name, result.files);
    }
  }
  if (failed) return 1;
  if (!output.size) throw new Error('No contract found in ' + input);
  if (!write) {
    console.log(`Checked ${files.length} source file(s)`);
    return 0;
  }

  // Validate the entire project before touching existing output. Only replace
  // files we generate. Keep Cargo.lock and user-written integration tests.
  for (const [name, contents] of output) {
    const root = join(buildDir, name);
    for (const [file, text] of Object.entries(contents)) {
      await writeFile(join(root, file), text);
    }
    console.log(relative('.', join(root, 'Cargo.toml')));
  }
  return 0;
}

export async function main(args: string[]) {
  const [command, input] = args;
  try {
    if (!command || command === '--help' || command === '-h') {
      console.log(help);
      return 0;
    }
    if (command === '--version' || command === '-V') {
      console.log(`cwsc ${version}`);
      return 0;
    }
    if (commands.includes(command)) {
      await packageCommand(args);
      return 0;
    }
    if (args.length > 2) throw new Error('Too many arguments');
    if (command === 'new' && input) {
      await scaffold(input);
      return 0;
    }
    if (command === 'check' || command === 'build') {
      return await run(input ?? '.', command === 'build');
    }
    throw new Error(help);
  } catch (error) {
    if (commands.includes(command)) {
      console.error(`cwsc ${command}: ${packageError(error)}`);
      return 1;
    }
    const location = input ?? 'cwsc';
    console.error(
      `${location}:1:1: error: ${error instanceof Error ? error.message : error}`
    );
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
