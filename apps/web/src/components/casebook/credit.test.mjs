import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

const cases = {
  anchor: [
    ['market', 'Home', /100,000 uusd/],
    ['reserve', 'End', /target amount/],
    ['aust', 'Home', /100,399/],
    ['collateral', 'End', /withdraws/],
    ['bid', 'End', /exceeds the bid/],
  ],
  mars: [
    ['bank', 'End', /7,000 uusdc/],
    ['borrow', 'ArrowLeft', /receives 1,000/],
    ['health', 'Home', /After 0 months/],
    ['refund', 'Home', /rolls back/],
  ],
};
const shots = process.env.CREDIT_SHOTS;

test('Credit diagrams work as static HTML, with a keyboard and from shared links', async (t) => {
  const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const origin = 'http://127.0.0.1:' + server.port;
  const page = await browser.newPage({
    viewport: { width: 390, height: 1050 },
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const html = await browser.newPage({ javaScriptEnabled: false });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(45000);
  const status = (r) => r.locator('svg desc').textContent();
  const ready = async (r) => {
    await page.waitForSelector('#' + (await r.getAttribute('id')) + '[aria-busy=false]');
    assert.ok(await r.locator('.notice').isHidden(), await r.locator('.notice').textContent());
    assert.equal(await r.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
    return status(r);
  };
  for (const [name, checks] of Object.entries(cases)) {
    const url = origin + base + 'casebook/' + name + '/';
    await html.goto(url);
    await page.goto(url);
    const results = new Map();
    let link;
    for (const [suffix, key, pattern] of checks) {
      const id = name + '-' + suffix;
      const block = html.locator('#' + id),
        root = page.locator('#' + id);
      assert.ok(await status(block));
      assert.ok(await block.locator('tbody tr').count());
      assert.ok(await block.locator('.controls').isHidden());
      assert.equal(await status(root), await status(block));
      assert.ok(await root.locator('[data-play]').isHidden());
      await root.locator('input').first().press(key);
      assert.match(await ready(root), pattern);
      if (suffix === 'health') {
        await root.getByRole('button', { name: '7.5', exact: true }).press('Enter');
        assert.match(await ready(root), /rejects/);
        await root.locator('input').press('ArrowRight');
        assert.match(await ready(root), /allows/);
      }
      if (suffix === 'reserve') {
        if (shots) await root.screenshot({ path: join(shots, id + '-funded.png') });
        await root.locator('input').press('Home');
        assert.match(await ready(root), /6,500 uusd less/);
      }
      if (suffix === 'collateral') {
        await root.locator('[name=unlock]').press('End');
        assert.match(await ready(root), /keeps all/);
      }
      results.set(id, [await status(root), await root.locator('tbody').textContent()]);
      await root.locator('[data-copy-url]').press('Enter');
      await root.getByText('Copied', { exact: true }).waitFor();
      link = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(new URL(link).hash, '#' + id);
    }
    await page.goto('about:blank');
    await page.goto(link);
    for (const [id, [description, rows]] of results) {
      const root = page.locator('#' + id);
      assert.equal(await ready(root), description);
      assert.equal(await root.locator('tbody').textContent(), rows);
      await root.locator('summary').press('Enter');
      assert.ok(await root.locator('table').isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      const file = page.waitForEvent('download');
      await root.locator('[data-svg]').press('Enter');
      const svg = await readFile(await (await file).path(), 'utf8');
      assert.ok(svg.includes(description));
      assert.match(svg, /--paper:/);
      assert.doesNotMatch(svg, /parsererror|data-journey|<script/);
      assert.ok(
        await page.evaluate(
          (xml) => new DOMParser().parseFromString(xml, 'image/svg+xml').documentElement.nodeName === 'svg',
          svg,
        ),
      );
      if (shots) await root.screenshot({ path: join(shots, id + '-table.png') });
    }
  }
  assert.deepEqual(errors, []);
});

test('Credit illustrations in both themes and in motion', async (t) => {
  const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1080 },
    reducedMotion: 'reduce',
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const name of Object.keys(cases)) {
    await page.goto('http://127.0.0.1:' + server.port + base + 'casebook/' + name + '/');
    await page.evaluate(() => document.fonts.ready);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    for (const width of [1440, 390, 768]) {
      await page.setViewportSize({ width, height: 1080 });
      for (const theme of ['dark', 'light']) {
        if ((await page.locator('html').getAttribute('data-theme')) !== theme)
          await page.locator('#theme').click();
        for (const [suffix] of cases[name]) {
          const id = name + '-' + suffix,
            root = page.locator('#' + id);
          const file = shots && join(shots, id + '-' + width + '-' + theme);
          await root.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          const clipped = await root.locator('svg').evaluate((svg) => {
            const frame = svg.getBoundingClientRect();
            return [...svg.querySelectorAll('text')]
              .filter((label) => {
                const b = label.getBoundingClientRect();
                return (
                  b.left < frame.left ||
                  b.right > frame.right ||
                  b.top < frame.top ||
                  b.bottom > frame.bottom
                );
              })
              .map((label) => label.textContent);
          });
          assert.deepEqual(clipped, [], id);
          if (file) await root.screenshot({ path: file + '.png' });
          await root.locator('[data-play]').press('Enter');
          const moving = await root.evaluate((el) => {
            const animations = el.getAnimations({ subtree: true });
            const duration = Math.max(...animations.map((a) => a.effect.getComputedTiming().endTime));
            for (const a of animations) {
              a.pause();
              a.currentTime = duration * 0.625;
            }
            return animations.length;
          });
          assert.ok(moving > 0, id);
          if (file) await root.screenshot({ path: file + '-moving.png' });
          if (shots && width === 1440 && theme === 'dark') {
            if (id === 'anchor-reserve') {
              for (const fraction of [0.1, 0.45, 0.85]) {
                await root.evaluate((el, f) => {
                  const animations = el.getAnimations({ subtree: true });
                  const duration = Math.max(...animations.map((a) => a.effect.getComputedTiming().endTime));
                  for (const a of animations) a.currentTime = duration * f;
                }, fraction);
                await root.screenshot({
                  path: join(shots, id + '-replay-' + Math.round(fraction * 100) + '.png'),
                });
              }
            }
            const file = page.waitForEvent('download');
            await root.locator('[data-svg]').press('Enter');
            await (await file).saveAs(join(shots, id + '.svg'));
          }
          await root.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.cancel()));
          assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
          console.log(id, width, theme, moving);
        }
      }
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
  }
  assert.deepEqual(errors, []);
});
