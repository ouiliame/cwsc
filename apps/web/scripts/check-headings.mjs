import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMarkdownProcessor, parseFrontmatter } from '@astrojs/markdown-remark';
import { parse } from 'parse5';

const app = fileURLToPath(new URL('../', import.meta.url));
const root = resolve(app, '../..');
const read = file => readFileSync(file, 'utf8');
const glossary = read(join(app, 'src/content/start/glossary.mdx'));

// Names of language constructs and their parts. Match whole words so that
// “statement” never lends credibility to an unrelated heading like “estate”.
const constructs = `
  callback compilation flow grammar integer lexical list source try else
  alias annotation argument assignment binding branch call catch closure collection
  comment constant constructor context conversion declaration default destructuring
  enum error exec export expression field loop function generic identifier if
  impl import inheritance initializer interface item iterator key literal map
  method migrate migration module operator optional override parameter pattern
  prefix propagation record return signature statement string struct submessage
  tuple type unit value variable variant visibility
  Addr BankMsg Binary Bool CW2 CosmosMsg Dec Decimal Duration ExecuteMsg Expiration
  InstantiateMsg MessageInfo QueryMsg Timestamp U32 U128 U256 WasmMsg delegate_exec
`;
const words = s => s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
const terms = new Set(words(constructs));
const phrases = [];
for (const match of glossary.matchAll(/\*\*([^*\n]+)\*\*/g)) {
  const entry = words(match[1]);
  if (entry.length === 1) terms.add(entry[0]);
  else phrases.push(' ' + entry.join(' ') + ' ');
}
const packages = new Set(JSON.parse(read(join(root, 'packages/registry/catalog.json')))
  .map(entry => entry.archive.name));

const exceptions = new Map([
  ['Site illustrations', 'Artwork guide for site contributors.'],
  ['Site icons', 'Icon guide for site contributors.'],
  ['Page not found', 'Standard HTTP 404 page title.'],
  ['Keyboard shortcuts', 'Names the key reference in the editor and lessons.'],
  ['Chapter map', 'Opens the list of Academy chapters.'],
  ['Task', 'Introduces the required edit in each lesson.'],
  ['Hint', 'Identifies the optional clue in each lesson.'],
  ['Solution', 'Identifies the completed lesson source.'],
]);

function known(word) {
  return terms.has(word) || terms.has(word.replace(/s$/, '')) ||
    terms.has(word.replace(/ies$/, 'y')) || terms.has(word.replace(/es$/, ''));
}

export function checkOutline(headings) {
  const issues = [];
  const parents = [{ depth: 0, children: new Set() }];
  for (const { depth, text } of headings) {
    const title = text.trim().replace(/\s+/g, ' ');
    const key = words(title.replace(/^\d+[.)]?\s+/, '')).join(' ');
    const fail = reason => issues.push('“' + title + '” ' + reason);
    if (/^(what|why|when|a|an|one|two)\b/i.test(key)) fail('starts with a forbidden word');
    if (/[?？]/.test(title)) fail('contains a question mark');
    if (!exceptions.has(title) && !packages.has(title) && !/^\w+\.cws · Read only$/.test(title)
      && !phrases.some(term => (' ' + key + ' ').includes(term)) && !words(title).some(known)) fail('needs a glossary term or a CWScript construct');

    while (parents.at(-1).depth >= depth) parents.pop();
    const siblings = parents.at(-1).children;
    if (siblings.has(key)) fail('duplicates a sibling heading');
    siblings.add(key);
    parents.push({ depth, children: new Set() });
  }
  return issues;
}

function* files(dir, extension) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['node_modules', 'dist', 'target'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path, extension);
    else if (entry.isFile() && extension.test(entry.name)) yield path;
  }
}

export function htmlOutline(html) {
  const headings = [];
  const content = node => node.value ?? node.childNodes.map(content).join('');
  function visit(node) {
    if (/^h[1-6]$/.test(node.tagName)) {
      const text = content(node).trim();
      // Empty placeholders are populated with the selected scenario at runtime.
      if (text) headings.push({ depth: Number(node.tagName[1]), text });
    } else if (node.tagName === 'title' && node.parentNode.tagName === 'head') {
      headings.push({ depth: 1, text: content(node).split(/ [|·] /)[0], browser: true });
    } else {
      node.childNodes?.forEach(visit);
    }
  }
  visit(parse(html));
  return headings;
}

async function main() {
  const problems = new Set();
  function check(file, outline) {
    for (const issue of checkOutline(outline)) problems.add(relative(root, file) + ' ' + issue);
  }
  const md = await createMarkdownProcessor({ syntaxHighlight: false });
  const sources = [
    ...files(app, /\.mdx?$/),
    ...files(join(root, 'docs'), /\.mdx?$/),
    ...files(join(root, 'packages/academy'), /\.mdx?$/),
    ...files(join(root, 'contracts/lib'), /^README\.md$/),
    join(root, 'packages/registry/README.md'),
  ];
  for (const file of sources) {
    const { content, frontmatter } = parseFrontmatter(read(file));
    const headings = htmlOutline((await md.render(content)).code);
    if (frontmatter.title) headings.unshift({ depth: 1, text: frontmatter.title });
    check(file, headings);
  }
  // The Academy exports its titles from TypeScript. Use the same course data
  // as Astro, including the sibling order, even when lint runs before a build.
  const academy = join(root, 'packages/academy/index.ts');
  const course = JSON.parse(execFileSync('bun', ['-e',
    'import { course } from "./index.ts"; console.log(JSON.stringify(course, ["title", "chapters", "lessons"]))',
  ], { cwd: join(root, 'packages/academy'), encoding: 'utf8' }));
  check(academy, [
    { depth: 1, text: course.title },
    ...course.chapters.flatMap(chapter => [
      { depth: 2, text: chapter.title },
      ...chapter.lessons.map(lesson => ({ depth: 3, text: lesson.title })),
    ]),
  ]);
  let count = 0;
  if (process.argv.includes('--built')) {
    for (const file of files(join(app, 'dist'), /\.html$/)) {
      const outline = htmlOutline(read(file));
      check(file, outline.filter(h => h.browser));
      check(file, outline.filter(h => !h.browser));
      count++;
    }
    if (!count) throw Error('No built pages found');
  }
  if (problems.size) {
    console.error([...problems].join('\n'));
    process.exitCode = 1;
  } else {
    console.log('Checked headings in ' + sources.length + ' Markdown files' +
      (count ? ', ' + count + ' rendered pages' : '') + ' and the Academy course.');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
