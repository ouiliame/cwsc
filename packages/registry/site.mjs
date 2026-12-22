import { base as siteBase } from '../../apps/web/site.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';

const site = new URL('../../apps/web/', import.meta.url);
const require = createRequire(
  new URL('package.json', site)
);
const { chromium } = require('playwright');
const { preview } = await import(require.resolve('astro'));
const catalog = JSON.parse(
  readFileSync(new URL('catalog.json', import.meta.url))
);
const active = catalog.filter(
  (row, i) =>
    catalog.findIndex((r) => r.archive.name === row.archive.name) === i
);
const cli = resolve(import.meta.dirname, '../compiler/dist/cwsc.js');
process.chdir(fileURLToPath(site));

test('static registry, package search and browser examples', async (t) => {
  const server = await preview({
    outDir: process.env.SITE_DIST || 'dist',
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  });
  t.after(() => server.stop());
  const url = 'http://127.0.0.1:' + server.port + siteBase + 'packages/';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const registry = url + 'registry/';
  const index = await (await fetch(registry + 'index.json')).json();
  assert.equal(index.length, catalog.length);
  for (const row of index) {
    const response = await fetch(
      registry + 'archives/' + row.name + '-' + row.version + '.json'
    );
    assert.equal(response.status, 200);
    assert.equal(
      createHash('sha256')
        .update(await response.bytes())
        .digest('hex'),
      row.sha256
    );
  }
  const proc = spawn('bun', [cli, 'search', 'owner'], {
    env: {
      ...process.env,
      CWSC_REGISTRY: registry,
      CWSC_CACHE: resolve('.cache/registry-test'),
    },
  });
  let result = '';
  proc.stdout.on('data', (bytes) => (result += bytes));
  proc.stderr.on('data', (bytes) => (result += bytes));
  assert.equal(await new Promise((done) => proc.on('exit', done)), 0, result);
  assert.match(result, /ownership@/);

  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(url);
    const fit = async (label) => {
      for (const theme of ['dark', 'light']) {
        if ((await page.locator('html').getAttribute('data-theme')) !== theme)
          await page.locator('#theme').click();
        assert.equal(
          await page.locator('html').getAttribute('data-theme'),
          theme
        );
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth),
          width
        );
        if (process.env.REGISTRY_SHOTS)
          await page.screenshot({
            path: resolve(
              process.env.REGISTRY_SHOTS,
              label + '-' + width + '-' + theme + '.png'
            ),
          });
      }
    };
    await fit('index');
    const input = page.locator('#registry-search');
    await input.fill('missing_handler');
    await page.locator('#registry-empty button').click();
    assert.equal(
      await page.locator('.reg-result:visible').count(),
      active.length
    );
    await input.fill('transfer_from');
    assert.equal(await page.locator('.reg-result:visible').count(), 1);
    await input.press('Enter');
    await page.waitForURL(url + 'cw20-base/');
    await fit('details');
    await page.locator('.reg-install button').click();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      await page.locator('.reg-install code').textContent()
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const { archive, studio, tests } of active) {
    await page.goto(url + archive.name + '/');
    assert.equal(await page.locator('.reg-tests li').count(), tests.length);
    const href = await page.locator('main .primary').getAttribute('href');
    assert.equal(decodeURIComponent(href.split('#code=')[1]), studio);
    await page.locator('main .primary').click();
    try {
      await page.waitForSelector('#source-view .cm-line', { timeout: 7000 });
    } catch (error) {
      console.error(
        archive.name,
        errors,
        (await page.locator('body').innerText()).slice(0, 500)
      );
      throw error;
    }
    await page.locator('#diagnostic .ok').waitFor({ timeout: 10000 });
    assert.match(
      await page.locator('#source-view').textContent(),
      new RegExp(studio.match(/contract (\w+)/)[1])
    );
  }
  assert.deepEqual(errors, []);
});
