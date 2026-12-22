// Run from the web package after a static build with
// node --test src/content/compiler/_boards.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';
import boards from '@cwscript/brand/boards/catalog.json' with { type: 'json' };

const output = process.env.BOARD_SHOTS;
const label = 'Drawn in December 2026 from the current code';
const contexts = ['inception/', 'compiler/', 'compiler/generation/', 'compiler/tests/', 'compiler/ports/'];

test('whiteboards and notebook pages in the built site', async t => {
  const server = await preview({ server: { host:'127.0.0.1', port:0 }, logLevel:'error' });
  t.after(() => server.stop());
  const origin = 'http://127.0.0.1:' + server.port + base;
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH });
  t.after(() => browser.close());

  for (const width of [390, 1440]) {
    const viewport = { width, height:width === 390 ? 844 : 950 };
    const page = await browser.newPage({ viewport });
    const ids = [];
    for (const path of [...contexts, 'inception/versions/', 'compiler/whiteboards/']) {
      const index = path === 'compiler/whiteboards/';
      await page.goto(origin + path);
      await page.evaluate(() => document.fonts.ready);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, path);
      if (index) {
        assert.equal(await page.locator('figure.board').count(), Object.keys(boards).length);
        assert.ok((await page.locator('article').innerText()).includes(label));
        const pdf = await page.request.get(await page.locator('article a[download$=".pdf"]').evaluate(a => a.href));
        assert.equal((await pdf.body()).subarray(0, 5).toString(), '%PDF-');
      }
      for (const figure of await page.locator('figure.board,figure.notebook').all()) {
        const id = (await figure.getAttribute('id'))?.slice('board-'.length);
        const img = figure.locator('img');
        await img.scrollIntoViewIfNeeded();
        // A successful HTTP response can still contain malformed XML.
        await img.evaluate(image => image.decode());
        assert.ok(await img.getAttribute('alt'));
        if (id) {
          if (!index) ids.push(id);
          assert.equal(await img.getAttribute('alt'), boards[id].alt);
          assert.equal(await figure.locator('.sources a').count(), boards[id].files.length);
          if (index && width === 390) {
            const link = figure.locator('a[download$=".excalidraw"]');
            const scene = await (await page.request.get(await link.evaluate(a => a.href))).json();
            assert.equal(scene.type, 'excalidraw');
            const labels = scene.elements.filter(e => e.type === 'text').map(e => e.text);
            assert.ok(labels.includes(label));
            const text = await img.evaluate(async image => {
              const xml = await (await fetch(image.src)).text();
              const svg = new DOMParser().parseFromString(xml, 'image/svg+xml');
              return [...svg.querySelectorAll('text')].map(node => node.textContent);
            });
            assert.deepEqual(text, labels);
          }
        } else {
          await figure.locator('summary').click();
          assert.match(await figure.locator('details').innerText(), /QueryModel|msg\.sender/);
        }
        if (output) {
          const name = id || (path === 'inception/' ? 'tree' : 'steps');
          // Keep the sticky header clear of tall transcriptions in element captures.
          const height = Math.ceil((await figure.boundingBox()).height) + 260;
          if (height > viewport.height) await page.setViewportSize({ width, height });
          await figure.evaluate(el => el.scrollIntoView({ block:'center', behavior:'instant' }));
          await figure.screenshot({path:join(output, (index ? 'index-' : '') + name + '-' + width + '.png'), animations:'disabled'});
          if (height > viewport.height) await page.setViewportSize(viewport);
        }
      }
      if (output && (index || path === 'inception/')) {
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({path:join(output, (index ? 'whiteboards' : 'origins') + '-' + width + '.png'), fullPage:true, animations:'disabled'});
      }
    }
    assert.deepEqual(ids.sort(), Object.keys(boards).sort());
    await page.close();
  }
});
