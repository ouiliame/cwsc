import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

process.chdir(fileURLToPath(new URL('../../../', import.meta.url)));

test('CWSimulate release, branch links, historical queries and small screens', async (t) => {
  const server = await preview({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const site = 'http://127.0.0.1:' + server.port + base;
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(9000);
  const text = (selector) => page.locator(selector).innerText();
  const ready = async (title) => {
    await page.locator('#cv-title', { hasText: title }).waitFor();
    await page.locator('#cv-receipt strong').waitFor();
    assert.equal(await page.locator('#cv-status').isVisible(), false);
  };
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready);
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      page.url()
    );
  };
  await page.goto(site + 'tools/cwsimulate/');
  await page.locator('.cv-trade input').press('Home');
  await page.waitForFunction(() => document.querySelector('.cv-trade output').textContent.startsWith('1,000'));
  assert.match(await text('.cv-trade output'), /^1,000 uaaa/);
  await page.locator('.cv-trade a').press('Enter');
  await ready('TerraSwap');
  assert.equal(await page.inputValue('[data-control=offer]'), '1000');
  await page.locator('#cv-reset').press('Enter');
  await page.locator('#cv-time').press('ArrowLeft');
  assert.match(await text('#cv-receipt'), /Slippage/);
  await page.locator('#cv-time').press('ArrowRight');
  await page.waitForSelector('animateMotion', { state: 'attached' });
  assert.match(await text('#cv-panels'), /79,760/);
  await page.locator('#cv-pin').press('Enter');
  await page.locator('[data-control=offer]').press('End');
  const comparison = await text('#cv-diff');
  assert.match(comparison, /125000\s+150000/);
  await page.reload();
  await ready('TerraSwap');
  assert.equal(await text('#cv-diff'), comparison);
  await page.click('#cv-pin');
  await page.click('[data-view=messages]');
  await page.click('[data-step="1"]');
  assert.match(await text('#cv-panels'), /register_token[\s\S]+register_pair/);
  await page.click('#cv-table');
  assert.equal(await page.locator('#cv-panels tbody tr').count(), 6);
  await page.click('[data-scenario=cw20]');
  await ready('CW20 token');
  await page.click('[data-view=chart]');
  await page.click('#cv-query summary');
  await page.fill('[name=query]', '{"token_info":{}}');
  await page.fill('[name=path]', 'total_supply');
  await page.locator('[name=path]').press('Enter');
  assert.match(await text('#cv-panels'), /110/);
  await page.click('#cv-table');
  assert.deepEqual(await page.locator('#cv-panels td:nth-child(2)').allTextContents(), [
    '100',
    '100',
    '100',
    '120',
    '110',
  ]);
  await page.click('[data-view=storage]');
  await page.click('#cv-table');
  await page.locator('.cv-drawer summary').first().press('Enter');
  assert.match(await text('.cv-drawer[open]'), /Previous/);
  await page.locator('#cv-time').press('ArrowLeft');
  assert.match(await text('.cv-drawer[open]'), /Previous/);
  await fits();

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [id, title] of Object.entries({
    'atomic-swap': 'AtomicSwap',
    loans: 'Lending book',
    ballot: 'DAO voting',
    counter: 'Counter',
    terraswap: 'TerraSwap',
  })) {
    await page.selectOption('#cv-choice', id);
    await ready(title);
    for (const value of await page
      .locator('#cv-compact option')
      .evaluateAll((opts) => opts.map((o) => o.value))) {
      await page.selectOption('#cv-compact', value);
      await fits();
      await page.locator('#cv-table').press('Enter');
      await page.locator('#cv-panels table').waitFor();
      await fits();
      await page.locator('#cv-table').press('Enter');
    }
    if (id === 'counter') {
      await page.click('#cv-pin');
      await page.locator('[data-control=reset]').press('Home');
      assert.match(await text('#cv-diff'), /CountIsZeroError/);
      await fits();
    }
  }
  await page.selectOption('#cv-compact', 'amm');
  await page.locator('#cv-time').press('ArrowLeft');
  await page.locator('#cv-time').press('ArrowRight');
  assert.equal(await page.locator('animateMotion').count(), 0);
  await page.locator('#cv-play').press('Enter');
  assert.match(await text('#cv-block'), /Block 1/);
  await page.locator('#cv-play').press('Enter');
  await page.click('#theme');
  await fits();
  assert.deepEqual(errors, []);
});
