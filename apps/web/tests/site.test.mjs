import { site, base } from '../site.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'parse5';
import { createHighlighter } from 'shiki';
import { grammar, themes } from '@cwscript/grammar';

const pages = new Map();
function elements(node) {
  return [node, ...(node.childNodes || []).flatMap(elements)].filter(n => n.attrs);
}

for (const name of readdirSync('dist', { recursive: true }).filter(file => file.endsWith('.html'))) {
  const html = readFileSync('dist/' + name, 'utf8');
  const nodes = elements(parse(html)).map(node => ({
    tag: node.tagName,
    ...Object.fromEntries(node.attrs.map(a => [a.name, a.value])),
  }));
  pages.set(base + name.replace(/index\.html$/, ''), { html, nodes });
}

const redirect = nodes => nodes.find(n => n['http-equiv'] === 'refresh');

test('Every page, section, fragment and local asset resolves under the configured base', () => {
  for (const key of ['start/cwscript', 'start/cosmwasm', 'start/chains', 'start/try', 'start/glossary',
    'build/projects', 'build/packages', 'build/testing', 'build/deploy', 'chains', 'ports',
    'tools/editors', 'tools/cwsimulate', 'academy', 'studio', 'explorer', 'packages', 'learn/install', 'learn/tutorial', 'language/state', 'examples',
    'design', 'inception', 'compiler', 'playground', 'status', 'credits']) {
    assert(pages.has(base + key + '/'), key);
  }
  assert(pages.has(base + '404.html'));
  for (const [path, { nodes, html }] of pages) {
    assert.equal(nodes.filter(n => n.tag === 'h1').length, 1, path);
    // A Markdown table can silently become a single paragraph in MDX.
    assert.doesNotMatch(html, /<p>\s*\|[^\n]+\|\s*\|\s*:?-{3,}/, path + ' needs an ApiTable');
    assert(!/\/home\/|\/Users\//.test(html), path);
    assert.equal(nodes.some(n => 'data-pagefind-body' in n), !path.endsWith('404.html') && !redirect(nodes), path);
    if (redirect(nodes)) {
      const target = redirect(nodes).content.slice('0;url='.length);
      assert(pages.has(target) && !redirect(pages.get(target).nodes), path);
    }
    for (const node of nodes) {
      const link = node.href || node.src;
      if (!link) continue;
      const target = new URL(link, site + path);
      const source = target.pathname.match(/^\/ouiliame\/cwsc\/(?:tree|blob)\/HEAD\/(.+)$/);
      if (target.hostname === 'github.com' && source) {
        assert(existsSync('../../' + decodeURIComponent(source[1])), link);
      }
      if (target.origin !== site) continue;
      const destination = target.pathname;
      const message = path + ' → ' + link;
      assert(destination.startsWith(base), message);
      assert(pages.has(destination) || existsSync('dist/' + destination.slice(base.length)), message);
      if (target.hash && !target.hash.startsWith('#code=')) {
        const id = decodeURIComponent(target.hash.slice(1));
        const targets = pages.get(destination)?.nodes.filter(n => n.id === id);
        assert.equal(targets?.length, 1, message);
        assert(!targets[0].class?.split(' ').includes('heading-alias'), 'Update link to current heading: ' + message);
      }
    }
  }
  assert(existsSync('dist/pagefind/pagefind.js'));
});

test('Each reading page has a next link and one open documentation group', () => {
  for (const [path, { nodes }] of pages) {
    if (redirect(nodes)) continue;
    const next = nodes.filter(n => n.tag === 'a' && n.rel === 'next');
    assert.equal(next.length, 1, path);
    assert.notEqual(next[0].href, path, path);
    const groups = nodes.filter(n => n.tag === 'details' && n.name === 'docs-desktop');
    if (!groups.length) continue;
    assert(groups.length <= 8, path);
    assert.equal(groups.filter(n => 'open' in n).length, 1, path);
  }
});

test('Only active navigation entries are marked current', () => {
  for (const [path, { nodes }] of pages) {
    const active = nodes.filter(n => n['aria-current'] === 'page');
    for (const node of active) assert.equal(node.href, path);
    if (path !== base && !path.endsWith('404.html') && !redirect(nodes)) assert(active.length > 0, path);
  }
});

test('Shiki highlights both themes in the built home page and MDX', async () => {
  for (const path of [base, base + 'start/cwscript/']) {
    const { html } = pages.get(path);
    assert.match(html, /#FF7428;--shiki-light:#C14400[^>]*>contract/i);
    assert.match(html, /#BF88EF[^>]*italic[^>]*>\s*#increment/i);
  }
  const h = await createHighlighter({ langs: [grammar], themes: Object.values(themes) });
  const tokens = h.codeToTokensBase('fail! "error"; exec! Cw20(addr).#send($info.sender); // example', { lang: 'cws', theme: themes.dark })[0];
  const color = text => tokens.find(token => token.content.trim() === text)?.color;
  assert.equal(color('fail!'), '#FF4128');
  assert.equal(color('exec!'), '#FF6128');
  assert.equal(color('$info'), '#75CCFF');
  assert.equal(color('sender'), '#97CCFF');
  h.dispose();
});

test('Each CWFiddle and Rust playground link passes a complete source file to cwsc', async () => {
  const { compile } = await import('../dist/generated/bundle.js');
  const sources = new Set();
  const inline = new Set();
  for (const { nodes } of pages.values()) {
    for (const node of nodes) {
      const { href } = node;
      if (!['playground','studio'].some(to => href?.startsWith(base + to + '/#code='))) continue;
      const text = decodeURIComponent(href.split('#code=')[1]);
      sources.add(text);
      if ('data-base' in node) inline.add(text);
    }
  }
  assert(inline.size > 30);
  for (const source of sources) {
    const { files, diagnostics } = compile(source);
    assert(files['src/lib.rs'], source.slice(0,120) + JSON.stringify(diagnostics));
    assert.match(files['Cargo.toml'], /cosmwasm-std/);
    // A crate with a placeholder can still pass cargo check.
    if (inline.has(source)) {
      assert.deepEqual(diagnostics, [], source.slice(0,120));
      assert.doesNotMatch(files['src/lib.rs'], /\btodo!\(/);
    }
  }
  const { source, rust } = JSON.parse(readFileSync('src/generated/site.json', 'utf8'));
  assert.deepEqual(rust, JSON.parse(readFileSync('src/samples/excerpts.json', 'utf8')));
  const output = compile(source).files['src/lib.rs'].split('\n');
  for (const item of rust) {
    const lines = item.code.split('\n');
    const from = item.line - 1;
    assert.deepEqual(lines.map(s => s.trim()), output.slice(from, from + lines.length).map(s => s.trim()));
  }
});

test('Only the four licensed web font files can enter the build', () => {
  const fonts = readdirSync('dist', { recursive: true }).filter(file => /berkeley/i.test(file));
  for (const file of fonts) assert.match(file, /^fonts\/berkeleymono-(regular|bold|italic|bolditalic)-webfont\.woff2$/);
  if (existsSync('public/fonts/berkeleymono-regular-webfont.woff2')) assert.equal(fonts.length, 4);
  assert.match(readFileSync('.gitignore', 'utf8'), /public\/fonts\/berkeleymono-\*/);
});

test('Every tab and the web manifest use the CWS square at the advertised dimensions', () => {
  const manifest = JSON.parse(readFileSync('dist/site.webmanifest'));
  for (const { nodes } of pages.values()) {
    for (const path of ['favicon.ico','favicon.svg','favicon-32.png','favicon-16.png','apple-touch-icon.png','site.webmanifest']) {
      assert(nodes.some(n => n.tag === 'link' && n.href === base + path), path);
    }
  }
  const size = (png, side) => assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)], [side,side]);
  assert(manifest.icons.some(i => i.purpose === 'maskable'));
  for (const icon of manifest.icons) size(readFileSync('dist/' + icon.src), parseInt(icon.sizes,10));
  size(readFileSync('dist/apple-touch-icon.png'),180);
  const ico = readFileSync('dist/favicon.ico');
  assert.equal(ico.readUInt16LE(4), 3);
  [16,32,48].forEach((side,i) => size(ico.subarray(ico.readUInt32LE(18 + 16*i)),side));
});
