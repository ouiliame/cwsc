import { lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { format } from '../../../fmt';
import { lint, rules, type Finding, type Rule } from '../../../lint';
import { explanations } from '../../../lint/explain';
import { markdown, reference, type Reference } from '../../../doc';
import { registryReferences } from '../../../doc/registry';
import { client } from '../../../client';
import { CWScriptProject } from '../projects';
import { inputSources } from './sources';
import { repl, replHelp } from './repl';

const help = {
  fmt: `cwsc fmt [--check | --stdout] [file.cws | project | directory ...]
Formats in place. --check lists changed paths and exits 1 without writing.
--stdout prints one source. A single - reads stdin and writes stdout.`,
  lint: `cwsc lint [--json] [file.cws | project | directory ...]
A single - reads stdin. Findings exit 1. Use cwsc check for compiler diagnostics.
cwsc lint --explain <rule> prints a rule's reference page.

${Object.entries(rules)
  .map(([code, text]) => code + '  ' + text)
  .join('\n')}`,
  doc: `cwsc doc [file.cws | project | --registry] [-o <directory> | --stdout]
Writes Markdown reference pages to build/doc. --registry uses the active
bundled packages. --stdout prints the pages without writing files.`,
  client: `cwsc client [file.cws | project] [-o <directory>]
Writes client.ts and schema.json under build/client/<crate> for each contract.
The schema describes JSON messages and declared query results for cosmwasm-std 1.5.`,
  repl: replHelp,
};

async function filesFor(inputs: string[]) {
  if (inputs.includes('-')) {
    if (inputs.length > 1) throw Error('stdin must be the only input');
    return inputs;
  }
  const files = new Set<string>();
  async function scan(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = join(dir, entry.name);
      if (
        entry.isDirectory() &&
        !['build', 'target', 'node_modules', 'dist'].includes(entry.name)
      )
        await scan(path);
      if (entry.isFile() && path.endsWith('.cws')) files.add(path);
    }
  }
  for (const path of inputs.length ? inputs : ['.']) {
    const file = await realpath(path);
    const info = await lstat(file);
    if (info.isFile() && file.endsWith('.cws')) files.add(file);
    else if (
      basename(file) === 'cwsproject.json' ||
      (info.isDirectory() && (await Bun.file(join(file, 'cwsproject.json')).exists()))
    ) {
      const project = await CWScriptProject.fromConfigFile(
        info.isDirectory() ? join(file, 'cwsproject.json') : file
      );
      await scan(project.sourceDir);
    } else if (info.isDirectory() && inputs.length) await scan(file);
    else
      throw Error(
        'Expected a CWScript source or project. Use . to scan the current directory.'
      );
  }
  if (!files.size) throw Error('No .cws sources found');
  return [...files].sort();
}

async function buffer(path: string) {
  return path === '-' ? await Bun.stdin.text() : readFile(path, 'utf8');
}
const display = (file: string) => (file === '-' ? '<stdin>' : relative('.', file));

async function formatCommand(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { check: { type: 'boolean' }, stdout: { type: 'boolean' } },
  });
  const files = await filesFor(positionals);
  if (values.stdout && (files.length !== 1 || values.check)) throw Error(help.fmt);
  const changed = new Map<string, string>();
  // Parse the entire selection before replacing any file.
  for (const file of files) {
    const text = await buffer(file);
    let next: string;
    try {
      next = format(text);
    } catch (error) {
      throw Error(
        display(file) + ':' + (error instanceof Error ? error.message : error)
      );
    }
    if (!values.check && (values.stdout || file === '-')) {
      process.stdout.write(next);
      return 0;
    }
    if (text !== next) changed.set(file, next);
  }
  for (const [file, next] of changed) {
    if (!values.check) await writeFile(file, next);
    console.log(display(file));
  }
  return values.check && changed.size ? 1 : 0;
}

async function lintCommand(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { json: { type: 'boolean' }, explain: { type: 'string' } },
  });
  if (values.explain !== undefined) {
    if (
      values.json ||
      positionals.length ||
      !Object.hasOwn(explanations, values.explain)
    )
      throw Error(help.lint);
    process.stdout.write(explanations[values.explain as Rule]);
    return 0;
  }
  const findings: Finding[] = [];
  for (const file of await filesFor(positionals)) {
    for (const issue of lint(await buffer(file)))
      findings.push({ ...issue, file: display(file) });
  }
  if (values.json) console.log(JSON.stringify(findings, null, 2));
  else
    for (const d of findings)
      console.error(
        `${d.file}:${d.line}:${d.column}: ${d.severity}${d.code ? '[' + d.code + ']' : ''}: ${d.message}`
      );
  return findings.length ? 1 : 0;
}

async function emitCommand(command: 'doc' | 'client', args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      'out-dir': { type: 'string', short: 'o' },
      registry: { type: 'boolean' },
      stdout: { type: 'boolean' },
    },
  });
  if (
    positionals.length > 1 ||
    (values.registry && positionals.length) ||
    (command === 'client' && (values.stdout || values.registry)) ||
    (values.stdout && values['out-dir'])
  )
    throw Error(help[command]);
  const pages: Reference[] = [];
  const output = new Map<string, string>();
  function put(path: string, text: string) {
    if (output.has(path)) throw Error('Duplicate output ' + path);
    output.set(path, text);
  }
  let buildDir = 'build';
  if (values.registry) pages.push(...registryReferences());
  else {
    const project = await inputSources(positionals[0] ?? '.');
    buildDir = project.buildDir;
    for (const file of project.files) {
      const unit = await project.load(file);
      if (command === 'doc') pages.push(reference(unit));
      else {
        const result = client(unit);
        if (!result) continue;
        put(join(result.name, 'client.ts'), result.typescript);
        put(
          join(result.name, 'schema.json'),
          JSON.stringify(result.schema, null, 2) + '\n'
        );
      }
    }
  }
  if (command === 'doc') {
    const links: string[] = [];
    for (const page of pages) {
      const slug = page.name.replace(/[^A-Za-z0-9_-]+/g, '-');
      const file = (slug.toLowerCase() === 'index' ? 'index-reference' : slug) + '.md';
      put(file, markdown(page));
      links.push('- [' + slug + '](' + file + ')');
    }
    if (values.stdout) {
      process.stdout.write([...output.values()].join('\n'));
      return 0;
    }
    put(
      'index.md',
      '# CWScript reference\n\nTargets cosmwasm-std 1.5.\n\n' + links.join('\n') + '\n'
    );
  }
  if (!output.size) throw Error('No contract found');
  const dir = values['out-dir'] ?? join(buildDir, command);
  for (const [name, text] of output) {
    const file = resolve(dir, name);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, text);
    console.log(display(file));
  }
  return 0;
}

export async function devtools(command: string, args: string[], counter: string) {
  if (!Object.hasOwn(help, command)) throw Error('Unknown tool ' + command);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(help[command as keyof typeof help]);
    return 0;
  }
  if (command === 'fmt') return formatCommand(args);
  if (command === 'lint') return lintCommand(args);
  if (command === 'doc' || command === 'client') return emitCommand(command, args);
  if (args.length > 1 || (args.length && !args[0].endsWith('.cws')))
    throw Error(help.repl);
  return repl(args.length ? await readFile(args[0], 'utf8') : counter);
}
