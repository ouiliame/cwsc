import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';
import { readFile } from 'node:fs/promises';

test('Astroport diagrams prerender, fork from inputs and restore working links', async (t) => {
  const server = await preview({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const site = 'http://127.0.0.1:' + server.port + base;
  const url = site + 'casebook/astroport/';
  const ids = ['machine', 'reserves', 'curves', 'route', 'shares'];
  const html = await browser.newPage({ javaScriptEnabled: false });
  await html.goto(url);
  for (const id of ids) {
    const root = html.locator('#astroport-' + id);
    assert.ok(await root.locator('svg desc').textContent());
    assert.ok(await root.locator('tbody tr').count());
    assert.equal(await root.locator('.controls').isVisible(), false);
  }
  await html.close();
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width: 390, height: 950 } });
  page.setDefaultTimeout(40000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  const select = (id) => page.locator('#astroport-' + id);
  const ready = async (id) => {
    await page.waitForSelector('#astroport-' + id + '[aria-busy=false]');
    const root = select(id);
    assert.ok(await root.locator('.notice').isHidden(), await root.locator('.notice').textContent());
    assert.equal(await root.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
    return await root.locator('svg desc').textContent();
  };
  const change = async (id, name, key) => {
    await select(id)
      .locator('[name=' + name + ']')
      .press(key);
    return ready(id);
  };
  assert.match(await change('machine', 'payment', 'End'), /90,511 C/);
  assert.match(await change('reserves', 'order', 'Home'), /releases 0 B/);
  assert.match(await change('reserves', 'order', 'End'), /498,500 B/);
  await change('curves', 'amp', 'End');
  assert.match(await change('curves', 'size', 'Home'), /amplification 200.*0 B/);
  await change('curves', 'size', 'End');
  const route = select('route');
  for (const step of [1, 2, 3, 4, 5, 6]) await route.locator('[data-step="' + step + '"]').press('Enter');
  assert.match(await route.innerText(), /Payment confirmed/);
  await route.locator('[data-fail]').press('Enter');
  assert.match(await ready('route'), /restores both pools/);
  assert.match(await route.innerText(), /Both swaps reversed/);
  assert.match(await change('shares', 'blocks', 'Home'), /claim 0 reward/);
  await change('shares', 'trades', 'End');
  await change('shares', 'deposit', 'End');
  await change('shares', 'blocks', 'End');
  const restored = await Promise.all(ids.map((id) => select(id).locator('svg desc').textContent()));
  await page.reload();
  for (const [i, id] of ids.entries()) {
    assert.equal(await ready(id), restored[i]);
    const root = select(id);
    const file = page.waitForEvent('download');
    await root.locator('[data-svg]').press('Enter');
    const svg = await readFile(await (await file).path(), 'utf8');
    assert.match(svg, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
    assert.ok(svg.includes(restored[i]));
    assert.match(svg, /--paper:/);
    await root.locator('summary').press('Enter');
    assert.ok(await root.locator('table').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await route.locator('[data-fail]').press('Enter');
  assert.match(await ready('route'), /Bob keeps/);
  for (const path of ['casebook', 'ports']) {
    await page.goto(site + path + '/');
    assert.equal(await page.locator('a .miniature svg').count(), 1);
  }
  assert.deepEqual(errors, []);
});
