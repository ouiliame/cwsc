#!/usr/bin/env bun
import { tmpdir } from 'node:os';
import { chainProfile, checkChain, release, validate } from './cli/release';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { writeFile } from './util/filesystem';
import { basename, join, relative, resolve, sep } from 'node:path';
import { version } from '../package.json';
import counterTests from '../../../contracts/examples/counter/counter.cwtest.cws' with { type: 'text' };
import counter from '../../../contracts/examples/counter/src/Counter.cws' with { type: 'text' };
import { compileFile, type Issue } from './compiler';
import { inputSources } from './cli/sources';
import {
  commands,
  packageCommand,
  packageError,
  packageHelp,
} from './cli/packages';

const help = `cwsc ${version}  |  CWScript for CosmWasm 1.5

Usage
  cwsc new <directory>       Create a Counter project
  cwsc test [paths...]       Run CWScript or TypeScript suites. See cwsc test --help
  cwsc fmt [paths...]        Format sources in place or use --check
  cwsc lint [paths...]       Report contract mistakes and explain lint rules
  cwsc doc [file|project]    Generate Markdown reference pages
  cwsc client [file|project] Generate a TypeScript client and JSON Schema
  cwsc repl [file]           Run a local interactive contract session
  cwsc check [file|project]  Report CWScript diagnostics without writing files
  cwsc build [file|project]  Generate Rust crates and print their manifest paths
  cwsc build --release [file|project]      Optimize and validate Wasm
  cwsc check --chain <name> [file|project|module.wasm]  Run the matching offline checker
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
  await writeFile(join(dir, 'counter.cwtest.cws'), counterTests);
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

async function run(
  input: string,
  write: boolean,
  optimize = false,
  chain?: string
) {
  const profile = chain ? chainProfile(chain) : undefined;
  if (profile && input.endsWith('.wasm')) {
    const hash = await validate(resolve(input));
    checkChain(profile, [input]);
    console.log(hash + '  ' + input);
    return 0;
  }
  const { files, owner, project, sources, buildDir, load } = await inputSources(input);
  const partialSources = new Set(owner?.config.cwsc?.allowPlaceholders);
  const output = new Map<string, Record<string, string>>();
  let failed = false;
  for (const file of files) {
    const source = await load(file);
    const result = compileFile(source, source.imports, {
      library: !!project,
      allowPlaceholders:
        !optimize &&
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
  if (!write && !profile) {
    console.log(`Checked ${files.length} source file(s)`);
    return 0;
  }

  // Validate the entire project before touching existing output. Only replace
  // files we generate. Keep Cargo.lock and user-written integration tests.
  const temp = profile ? await mkdtemp(join(tmpdir(), 'cwsc-')) : null;
  const target = resolve(
    process.env.CARGO_TARGET_DIR ?? join(temp ?? buildDir, 'target')
  );
  const paths = [];
  try {
    for (const [name, contents] of output) {
      const root = join(temp ?? buildDir, name);
      for (const [file, text] of Object.entries(contents)) {
        await writeFile(join(root, file), text);
      }
      if (optimize) paths.push(await release(root, target));
      if (write)
        console.log(
          relative('.', join(root, optimize ? 'contract.wasm' : 'Cargo.toml'))
        );
    }
    if (profile) checkChain(profile, paths);
  } finally {
    if (temp) await rm(temp, { recursive: true, force: true });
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
    if (['fmt', 'lint', 'doc', 'client', 'repl'].includes(command)) {
      try {
        const { devtools } = await import('./cli/devtools');
        return await devtools(command, args.slice(1), counter);
      } catch (error) {
        console.error('cwsc ' + command + ': ' + packageError(error));
        return 1;
      }
    }
    if (command === 'test') {
      try {
        const { testCommand } = await import('../../testing/cli');
        return await testCommand(args.slice(1));
      } catch (error) {
        console.error('cwsc test: ' + (error instanceof Error ? error.message : error));
        return 1;
      }
    }
    if (commands.includes(command)) {
      await packageCommand(args);
      return 0;
    }
    if (command === 'check' || command === 'build') {
      const rest = args.slice(1);
      let chain: string | undefined;
      let optimize = false;
      const flag = command === 'build' ? '--release' : '--chain';
      const i = rest.indexOf(flag);
      if (i !== -1) {
        optimize = true;
        rest.splice(i, 1);
        if (command === 'check') {
          chain = rest.splice(i, 1)[0];
          if (!chain || chain.startsWith('-'))
            throw Error('Expected a chain name');
        }
      }
      if (rest.length > 1 || rest[0]?.startsWith('-'))
        throw Error('Unexpected arguments: ' + rest.join(' '));
      return await run(rest[0] ?? '.', command === 'build', optimize, chain);
    }
    if (args.length > 2) throw new Error('Too many arguments');
    if (command === 'new' && input) {
      await scaffold(input);
      return 0;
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
