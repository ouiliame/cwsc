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

test('Every page, section, fragment and local asset resolves under the configured base', () => {
  for (const key of ['learn/overview', 'learn/install', 'learn/tutorial', 'language/state', 'examples',
    'design', 'inception', 'compiler', 'playground', 'status', 'credits']) {
    assert(pages.has(base + key + '/'), key);
  }
  assert(pages.has(base + '404.html'));
  for (const [path, { nodes, html }] of pages) {
    assert.equal(nodes.filter(n => n.tag === 'h1').length, 1, path);
    assert(!/\/home\/|\/Users\//.test(html), path);
    assert.equal(nodes.some(n => 'data-pagefind-body' in n), !path.endsWith('404.html'), path);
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
        assert(pages.get(destination)?.nodes.some(n => n.id === decodeURIComponent(target.hash.slice(1))), message);
      }
    }
  }
  assert(existsSync('dist/pagefind/pagefind.js'));
});

test('Only active navigation entries are marked current', () => {
  for (const [path, { nodes }] of pages) {
    const active = nodes.filter(n => n['aria-current'] === 'page');
    for (const node of active) assert.equal(node.href, path);
    if (path !== base && !path.endsWith('404.html')) assert(active.length > 0, path);
  }
});

test('Shiki highlights both themes in the built home page and MDX', async () => {
  for (const path of [base, base + 'learn/overview/']) {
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

test('Each playground link passes a complete source file to cwsc', async () => {
  const { compile } = await import('../dist/generated/bundle.js');
  const sources = new Set();
  for (const { nodes } of pages.values()) {
    for (const { href } of nodes) {
      if (href?.startsWith(base + 'playground/#code=')) sources.add(decodeURIComponent(href.split('#code=')[1]));
    }
  }
  assert(sources.size > 1);
  for (const source of sources) {
    const { files, diagnostics } = compile(source);
    assert(files['src/lib.rs'], JSON.stringify(diagnostics));
    assert.match(files['Cargo.toml'], /cosmwasm-std/);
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
