import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

const studies = {
  'casebook/dao-dao': [
    ['dao-chamber', 'Bob', /stays open/],
    ['dao-members', 'Opening block', /selected list has weight 3/],
    ['dao-ballot', 'Alice', /ballot counts/],
    ['dao-execute', 'Set Tuesday', /saves Tuesday/],
  ],
  'casebook/terraswap': [
    ['terra-locks', 'End', /100,000 A/],
    ['terra-spread', 'Home', /1,000 A/],
    ['terra-deposit', 'Home', /exceeds/, 'tolerance'],
    ['terra-minimum', 'ArrowRight', /rejects/],
  ],
  'casebook/mirror': [
    ['mirror-press', 'Home', /100,000 uusd/],
    ['mirror-ratio', 'ArrowLeft', /keeps all/],
    ['mirror-burn', 'Burn all', /removes/],
  ],
  'ports/cw3': [
    ['cw3-treasury', 'End', /cannot pay/],
    ['cw3-votes', 'Bob votes yes', /status is passed/],
    ['cw3-payment', 'Retry', /pays the printer 15/],
  ],
};
const shots = process.env.GOVERN_SHOTS;
async function start(t) {
  const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({
    reducedMotion: 'reduce',
    viewport: { width: 390, height: 1000 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  page.setDefaultTimeout(60000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  return { page, browser, url: 'http://127.0.0.1:' + server.port + base };
}
async function fits(root) {
  assert.deepEqual(
    await root.evaluate((el) => {
      const rect = el.querySelector('svg').getBoundingClientRect();
      const errors = [];
      if (document.documentElement.scrollWidth > innerWidth) errors.push('Page overflow');
      for (const path of el.querySelectorAll('svg path')) {
        if (path.closest('[data-journey]')) continue;
        const a = path.getBoundingClientRect();
        if (a.left < rect.left || a.right > rect.right || a.top < rect.top || a.bottom > rect.bottom)
          errors.push('Clipped geometry ' + path.getAttribute('d').slice(0, 20));
      }
      const texts = Array.from(el.querySelectorAll('svg text'));
      for (const [i, text] of texts.entries()) {
        const a = text.getBoundingClientRect();
        if (a.left < rect.left || a.right > rect.right || a.top < rect.top || a.bottom > rect.bottom)
          errors.push('Clipped ' + text.textContent);
        for (const other of texts.slice(i + 1)) {
          const b = other.getBoundingClientRect();
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
          )
            errors.push(text.textContent + ' overlaps ' + other.textContent);
        }
      }
      return errors;
    }),
    [],
    await root.getAttribute('id'),
  );
}

test('Contract figures prerender, run from the keyboard and share settled results', async (t) => {
  const { page, browser, url } = await start(t);
  const html = await browser.newPage({ javaScriptEnabled: false });
  const ready = async (id) => {
    const root = page.locator('#' + id + '[aria-busy=false]');
    await root.waitFor();
    assert.ok(
      await root.locator('.notice').isHidden(),
      id + ' ' + (await root.locator('.notice').textContent()),
    );
    assert.equal(await root.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
    return [await root.locator('svg desc').textContent(), await root.locator('tbody').textContent()];
  };
  for (const [path, figures] of Object.entries(studies)) {
    await html.goto(url + path + '/');
    await page.goto(url + path + '/');
    await page.evaluate(() => document.fonts.ready);
    const results = new Map();
    let link;
    for (const [id, action, expected, name] of figures) {
      const root = page.locator('#' + id);
      const fallback = html.locator('#' + id);
      assert.ok(await fallback.locator('svg desc').textContent());
      assert.ok(await fallback.locator('tbody tr').count());
      assert.ok(await fallback.locator('.controls').isHidden());
      assert.ok(await root.locator('[data-play]').isHidden());
      assert.equal(
        await root.locator('tbody').textContent(),
        await fallback.locator('tbody').textContent(),
      );
      await fits(root);
      if (['End', 'Home', 'ArrowLeft', 'ArrowRight'].includes(action))
        await root.locator(name ? '[name=' + name + ']' : 'input').press(action);
      else await root.getByRole('button', { name: action, exact: true }).press('Enter');
      const result = await ready(id);
      assert.match(result[0], expected);
      results.set(id, result);
      await root.locator('[data-copy-url]').press('Enter');
      await root.getByText('Copied', { exact: true }).waitFor();
      link = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(new URL(link).hash, '#' + id);
    }
    await page.goto('about:blank');
    await page.goto(link);
    for (const [id, result] of results) {
      const root = page.locator('#' + id);
      assert.deepEqual(await ready(id), result);
      await root.locator('summary').press('Enter');
      assert.ok(await root.locator('table').isVisible());
      await fits(root);
      const download = page.waitForEvent('download');
      await root.locator('[data-svg]').press('Enter');
      const svg = await readFile(await (await download).path(), 'utf8');
      assert.match(svg, /--paper:/);
      assert.doesNotMatch(svg, /data-journey|parsererror|<script/);
      assert.equal(
        await page.evaluate(
          (xml) =>
            new DOMParser().parseFromString(xml, 'image/svg+xml').querySelector('desc')?.textContent,
          svg,
        ),
        result[0],
      );
      if (shots) {
        await writeFile(join(shots, id + '.svg'), svg);
        await root.screenshot({ path: join(shots, id + '-table.png') });
        if (id === 'terra-minimum') {
          await root.locator('summary').press('Enter');
          await page.emulateMedia({ reducedMotion: 'no-preference' });
          // The media query listener reveals Replay asynchronously. Until it
          // runs, pressing Enter can toggle the previously focused summary.
          await root.locator('[data-play]').waitFor({ state: 'visible' });
          await root.locator('[data-play]').press('Enter');
          assert.ok(await root.locator('table').isHidden());
          const reversing = await root.evaluate((el) => {
            const animations = el.getAnimations({ subtree: true });
            const total = Math.max(...animations.map((a) => a.effect.getComputedTiming().endTime));
            for (const a of animations) {
              a.pause();
              a.currentTime = total * 0.875;
            }
            return Array.from(el.querySelectorAll('[data-journey]')).some(
              (g) => +getComputedStyle(g).opacity > 0,
            );
          });
          assert.ok(reversing);
          await root.screenshot({ path: join(shots, 'terra-minimum-rollback.png') });
          await page.emulateMedia({ reducedMotion: 'reduce' });
        }
      }
    }
  }
});
if (shots)
  test('Contract drawings at rest and in motion', async (t) => {
    const { page, url } = await start(t);
    for (const [path, figures] of Object.entries(studies)) {
      await page.goto(url + path + '/');
      await page.evaluate(() => document.fonts.ready);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      for (const width of [1440, 768, 390]) {
        await page.setViewportSize({ width, height: 1160 });
        for (const theme of ['dark', 'light']) {
          if ((await page.locator('html').getAttribute('data-theme')) !== theme)
            await page.locator('#theme').click();
          for (const [id] of figures) {
            const root = page.locator('#' + id);
            const prefix = join(shots, id + '-' + width + '-' + theme);
            await root.evaluate((el) => {
              el.scrollIntoView({ block: 'center' });
              el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
            });
            await fits(root);
            await root.screenshot({ path: prefix + '.png' });
            await root.locator('[data-play]').press('Enter');
            const visible = await root.evaluate((el) => {
              const animations = el.getAnimations({ subtree: true });
              const duration = Math.max(...animations.map((a) => a.effect.getComputedTiming().endTime));
              for (const animation of animations) {
                animation.pause();
                animation.currentTime = duration * 0.635;
              }
              return Array.from(el.querySelectorAll('[data-journey]')).some(
                (g) => +getComputedStyle(g).opacity > 0,
              );
            });
            assert.ok(visible, id);
            await root.screenshot({ path: prefix + '-moving.png' });
            if (id === 'mirror-press') {
              // The press finishes before the outgoing token moves. Start a
              // fresh replay to sample it while its animation is still active.
              await root.locator('[data-play]').press('Enter');
              await root.evaluate((el) => {
                const ram = el.querySelector('[data-stroke]').getAnimations()[0];
                const { delay, duration } = ram.effect.getTiming();
                for (const a of el.getAnimations({ subtree: true })) {
                  a.pause();
                  a.currentTime = delay + duration / 2;
                }
              });
              await root.screenshot({ path: prefix + '-stamp.png' });
            }
            await root.evaluate((el) => el.getAnimations({ subtree: true }).forEach((a) => a.cancel()));
          }
        }
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
    }
  });
