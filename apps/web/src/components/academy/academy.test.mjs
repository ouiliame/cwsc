import { base as siteBase } from '../../../site.mjs';
// From apps/web/ after bun run build: node --test src/components/academy/academy.test.mjs
import { strict as assert } from 'node:assert';
import { chromium } from 'playwright';
import { test } from 'node:test';
import { join } from 'node:path';
import { preview } from 'astro';


const output = process.env.ACADEMY_SCREENSHOTS;
async function shot(page, name, fullPage = false) {
  if (!output) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(output, name + '.png'), fullPage, animations: 'disabled' });
}

test('Academy on the built site', async t => {
  const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const errors = [];
  const base = 'http://127.0.0.1:' + server.port + siteBase + 'academy/';
  async function open(width, height) {
    const page = await browser.newPage({ viewport: { width, height }, isMobile: width < 500, hasTouch: width < 500 });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => { console.error(e.message); errors.push(e.message); });
    page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
    await page.goto(base);
    await page.waitForSelector('[data-state=mismatch]');
    return page;
  }
  const page = await open(1440, 900);
  const links = await page.locator('#map a').evaluateAll(items => items.map(a => a.href));
  assert.equal(links.length, 30);
  let count = 0;
  const rows = [];
  for (const [i, url] of links.entries()) {
    if (i) await page.goto(url);
    await page.waitForSelector('[data-state=mismatch]');
    const id = await page.locator('#main').getAttribute('data-id');
    assert.ok(await page.locator('.ac-task').evaluate(el => el.scrollHeight <= el.clientHeight), id);
    const checks = page.locator('.ac-receipt');
    const steps = await checks.count();
    const failed = page.locator('.ac-receipt[data-pass=false]').first();
    assert.ok(await failed.isVisible());
    assert.match(await failed.innerText(), /Expected/);
    assert.ok(await page.locator('.ac-receipt .ac-pair').count() > 0);
    const mismatch = await failed.locator('summary').innerText();
    rows.push([id, mismatch.replace(/\s+/g, ' '), steps]);
    if (!i) {
      await shot(page, '01-desktop');
      await page.click('[data-dialog=hint]');
      await page.waitForSelector('#hint[open] p');
      await page.keyboard.press('Escape');
    }
    if (i === 13) {
      await failed.locator('[data-trace]').click();
      assert.match(await page.locator('#trace .st-bar').innerText(), /refund/);
      await page.keyboard.press('Escape');
    }
    if (i === 24) await shot(page, '25-starter');
    await page.click('[data-dialog=answer]');
    await page.waitForSelector('#answer .cm-activeLine');
    if (i === 24) await shot(page, '25-solution');
    await page.click('#use-answer');
    await page.waitForSelector('[data-state=edited]');
    if (!i) await page.keyboard.press('Control+Enter');
    else await page.click('#check');
    await page.waitForSelector('[data-state=passed]');
    assert.equal(await page.locator('.ac-receipt[data-pass=true]').count(), steps);
    assert.equal(await page.locator('#completed').innerText(), (i + 1) + ' / 30 passed');
    count += steps;

    if (!i) {
      await shot(page, '01-passed');
      await page.reload();
      await page.waitForSelector('[data-state=passed]');
      await page.click('[data-dialog=generated]');
      await page.waitForSelector('#ac-generated .cm-line');
      assert.match(await page.locator('#jump-rust option:checked').innerText(), /instantiate_impl/);
      await shot(page, '01-rust');
      await page.keyboard.press('Escape');
    }
    if (i === 24) {
      await page.click('[data-dialog=companion]');
      await page.waitForSelector('#ac-companion .cm-line');
      assert.equal(await page.locator('#ac-companion [contenteditable]').getAttribute('contenteditable'), 'false');
      await page.keyboard.press('Escape');
      const rollback = checks.filter({ hasText: 'SwapFailed' }).first();
      if (!await rollback.evaluate(el => el.open)) await rollback.locator('summary').click();
      assert.match(await rollback.innerText(), /Rolled back/);
      await rollback.locator('[data-trace]').click();
      await page.waitForSelector('#step');
      await page.keyboard.press('ArrowRight');
      assert.equal(await page.locator('#step').inputValue(), '2');
      await page.keyboard.press('End');
      await shot(page, '25-trace');
      await page.keyboard.press('Escape');
    }
    console.log(id, 'starter differs at', rows.at(-1)[1], 'solution passed', steps);
  }
  console.log(count, 'solution checks');
  assert.equal(count, 282);
  await page.click('[data-dialog=map]');
  assert.equal(await page.locator('#map :focus').getAttribute('href'), new URL(links.at(-1)).pathname);
  await shot(page, '30-map');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForURL(links[1]);
  await page.waitForSelector('[data-state=passed]');
  await page.click('#restore');
  await page.click('#check');
  await page.waitForSelector('[data-state=mismatch]');
  await page.locator('#ac-code .cm-content').fill('contract Counter {');
  await page.click('#check');
  await page.waitForSelector('[data-state=error]');
  await page.click('#receipts button');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.waitForURL(links[2]);
  await page.close();

  const mobile = await open(390, 844);
  await shot(mobile, '01-phone', true);
  await mobile.click('[data-jump=editor]');
  await shot(mobile, '01-phone-editor');
  const content = mobile.locator('#ac-code .cm-content');
  await content.fill((await content.innerText()).replace('= 0;', '= 10;'));
  await mobile.click('#check');
  await mobile.waitForSelector('[data-state=passed]');
  await shot(mobile, '01-phone-passed');
  for (const url of links) {
    await mobile.goto(url);
    await mobile.waitForSelector('[data-state=mismatch],[data-state=passed]');
    assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth), 390, url);
  }
  await mobile.locator('.ac-map').click();
  await mobile.waitForSelector('#map[open]');
  await shot(mobile, '30-phone-map');
  await mobile.keyboard.press('Escape');
  await mobile.click('#theme');
  await shot(mobile, '30-phone-light', true);
  assert.deepEqual(errors, []);
});
