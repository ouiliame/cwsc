import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { checkOutline, htmlOutline } from '../scripts/check-headings.mjs';

const heading = (text, depth = 2) => ({ text, depth });

test('leading articles and questions fail even with valid technical terms', () => {
  for (const word of ['What', 'WHY', 'when', 'A', 'An', 'One', 'Two', '01 A']) {
    assert.match(checkOutline([heading(word + ' contract')]).join(), /forbidden word/);
  }
  assert.match(checkOutline([heading('Error rollback?')]).join(), /question mark/);
  assert.deepEqual(checkOutline([heading('Annotations'), heading('Deploy a contract to a testnet')]), []);
});

test('siblings share a parent across subsections, but unrelated sections may reuse a heading', () => {
  const outline = htmlOutline('<h2>Query handlers</h2><h3>Parameters</h3>' +
    '<h2>Execute handlers</h2><h3>Parameters</h3>');
  assert.deepEqual(checkOutline(outline), []);
  assert.match(checkOutline([...outline, heading('query   HANDLERS')]).join(), /duplicates/);
});

test('terms must match whole words or phrases', () => {
  for (const title of ['Things to remember', 'Estates', 'Static pictures']) {
    assert.match(checkOutline([heading(title)]).join(), /glossary/);
  }
  assert.deepEqual(checkOutline(['Reply handlers', 'Static analysis', 'Queries', 'Hint'].map(t => heading(t))), []);
});

test('the browser title is separate from the document outline and excludes branding', () => {
  const outline = htmlOutline('<title>Overview | CWScript</title><h1>Storage <code>maps</code></h1>');
  assert.equal(outline[0].text, 'Overview');
  assert.equal(outline[1].text, 'Storage maps');
  assert.match(checkOutline(outline).join(), /glossary/);
});
