import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

const shots = process.env.ASSET_SHOTS;
const studies = {
  'ports/hub': { 'hub-tower': 'End', 'hub-rate': 'Home', 'hub-transfer': 'End', 'hub-delay': 'At release' },
  'ports/market': {
    'nft-sale': 'Home',
    'nft-custody': 'Before listing',
    'nft-fee': 'End',
    'nft-withdraw': 'After sale',
  },
  'ports/stream': { 'stream-days': 'End', 'stream-earned': 'Home', 'stream-caller': 'Twice' },
  'examples/atomic-swap': {
    'atomic-safe': 'Deposit',
    'atomic-deposit': 'uosmo',
    'atomic-refund': 'Owner twice',
  },
  'examples/cw20': { 'cw20-ledger': 'End', 'cw20-transfer': 'Home', 'cw20-supply': 'End' },
};
async function open(t) {
  const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({
    viewport: { width: 390, height: 1150 },
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  return { page, browser, url: 'http://127.0.0.1:' + server.port + base };
}
async function fits(root) {
  const errors = await root.evaluate((el) => {
    const rect = el.querySelector('svg').getBoundingClientRect();
    const errors = [];
    if (document.documentElement.scrollWidth > innerWidth) errors.push('Horizontal scroll');
    const text = [...el.querySelectorAll('svg text')];
    for (const item of el.querySelectorAll('svg path,svg text')) {
      if (item.closest('[data-journey]')) continue;
      const r = item.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      if (
        r.left < rect.left - 1 ||
        r.top < rect.top - 1 ||
        r.right > rect.right + 1 ||
        r.bottom > rect.bottom + 1
      )
        errors.push(item.textContent || item.outerHTML.slice(0, 45));
      if (!text.includes(item)) {
        // A correct viewBox can still put a label inside a building.
        if (item.getAttribute('fill') !== 'none')
          for (const caption of text) {
            const c = caption.getBoundingClientRect();
            if (c.left >= r.right || c.right <= r.left || c.top >= r.bottom || c.bottom <= r.top) continue;
            const inverse = item.getScreenCTM().inverse();
            for (const y of [c.top + c.height * 0.23, c.bottom - c.height * 0.2]) {
              const x = Math.max(c.left, Math.min(c.right, r.left + r.width / 2));
              if (item.isPointInFill(new DOMPoint(x, y).matrixTransform(inverse)))
                errors.push(caption.textContent + ' touches a block');
            }
          }
        continue;
      }
      for (const other of text.slice(text.indexOf(item) + 1)) {
        const o = other.getBoundingClientRect();
        if (
          Math.min(o.right, r.right) - Math.max(o.left, r.left) > 1 &&
          Math.min(o.bottom, r.bottom) - Math.max(o.top, r.top) > 2
        )
          errors.push(item.textContent + ' overlaps ' + other.textContent);
      }
    }
    return errors;
  });
  assert.deepEqual(errors, [], (await root.getAttribute('id')) + ' ' + errors.join(', '));
}
async function download(page, button, id) {
  const event = page.waitForEvent('download');
  await button.press('Enter');
  const svg = await readFile(await (await event).path(), 'utf8');
  assert.match(svg, /--paper:/);
  assert.doesNotMatch(svg, /parsererror|<script|data-journey/);
  if (shots) await writeFile(join(shots, id + '.svg'), svg);
  return svg;
}
test('Asset figures have static readings and restore worker results and SVGs from keyboard settings', async (t) => {
  const { page, browser, url } = await open(t);
  const html = await browser.newPage({ javaScriptEnabled: false });
  for (const [path, figures] of Object.entries(studies)) {
    await html.goto(url + path + '/');
    await page.goto(url + path + '/');
    const results = {};
    let link;
    for (const [id, action] of Object.entries(figures)) {
      const root = page.locator('#' + id);
      const initial = await html.locator('#' + id + ' tbody').textContent();
      assert.ok(initial);
      assert.equal(await root.locator('tbody').textContent(), initial);
      assert.ok(await root.locator('[data-play]').isHidden());
      await fits(root);
      if (['Home', 'End'].includes(action)) await root.locator('input').first().press(action);
      else await root.getByRole('button', { name: action, exact: true }).press('Enter');
      await page.locator('#' + id + '[aria-busy=false]').waitFor();
      assert.ok(await root.locator('.notice').isHidden(), id);
      results[id] = await root.locator('tbody').textContent();
      assert.notEqual(results[id], initial);
      assert.equal(await root.evaluate((el) => el.getAnimations({ subtree: true }).length), 0);
      await root.locator('[data-copy-url]').press('Enter');
      await root.getByText('Copied', { exact: true }).waitFor();
      link = await page.evaluate(() => navigator.clipboard.readText());
      assert.equal(new URL(link).hash, '#' + id);
    }
    await page.goto('about:blank');
    await page.goto(link);
    for (const [id, value] of Object.entries(results)) {
      const root = page.locator('#' + id + '[aria-busy=false]');
      assert.equal(await root.locator('tbody').textContent(), value);
      await root.locator('summary').press('Enter');
      assert.ok(await root.locator('table').isVisible());
      await fits(root);
      const svg = await download(page, root.locator('[data-svg]'), id);
      assert.equal(
        await page.evaluate(
          (xml) => new DOMParser().parseFromString(xml, 'image/svg+xml').querySelector('desc')?.textContent,
          svg,
        ),
        await root.locator('svg desc').textContent(),
      );
      if (shots) await root.screenshot({ path: join(shots, id + '-table.png') });
    }
  }
});
if (shots)
  test('Asset diagrams in both themes during playback and at rest', async (t) => {
    const { page, url } = await open(t);
    for (const [path, figures] of Object.entries(studies)) {
      await page.goto(url + path + '/');
      await page.evaluate(() => document.fonts.ready);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      for (const width of [1440, 390]) {
        await page.setViewportSize({ width, height: 1150 });
        for (const theme of ['dark', 'light']) {
          if ((await page.locator('html').getAttribute('data-theme')) !== theme)
            await page.locator('#theme').click();
          for (const id of Object.keys(figures)) {
            const root = page.locator('#' + id);
            const prefix = join(shots, id + '-' + width + '-' + theme);
            await root.evaluate((el) => {
              el.scrollIntoView({ block: 'center' });
              el.getAnimations({ subtree: true }).forEach((a) => a.cancel());
            });
            await fits(root);
            await root.screenshot({ path: prefix + '.png' });
            await root.locator('[data-play]').press('Enter');
            assert.ok(
              await root.evaluate((el) => {
                const animations = el.getAnimations({ subtree: true });
                const total = Math.max(...animations.map((a) => a.effect.getComputedTiming().endTime));
                for (const a of animations) {
                  a.pause();
                  a.currentTime = 0.67 * total;
                }
                return [...el.querySelectorAll('[data-journey]')].some(
                  (g) => +getComputedStyle(g).opacity > 0,
                );
              }),
              id,
            );
            await root.screenshot({ path: prefix + '-moving.png' });
          }
        }
      }
      await page.emulateMedia({ reducedMotion: 'reduce' });
    }
  });
test('Deployment selection reads the chosen network and rejects changed code', async (t) => {
  const { page, browser, url } = await open(t);
  const path = url + 'build/testnet-deployments/';
  const html = await browser.newPage({ javaScriptEnabled: false });
  await html.goto(path);
  const sections = html.locator('[data-network]');
  const records = await sections.evaluateAll((nodes) =>
    nodes.map((el) => ({
      ...el.dataset,
      instances: [...el.querySelectorAll('[data-instance]')].map((e) => JSON.parse(e.dataset.instance)),
    })),
  );
  assert.equal(records.length, 3);
  let changed = false,
    offline = false;
  let reads = 0;
  const live = process.env.ASSET_LIVE;
  if (!live)
    await page.route(
      (url) => url.protocol === 'https:',
      (route) => {
        const href = route.request().url();
        const r = records.find((r) => href.startsWith(r.rest + '/'));
        if (!r || offline) return route.abort();
        const path = href.slice(r.rest.length);
        const entry = r.instances.find((x) => path.includes(x.address) || path.endsWith('/code/' + x.codeId));
        const respond = (json) => route.fulfill({ json });
        if (path.endsWith('/latest'))
          return respond({ block: { header: { chain_id: r.network, height: r.height } } });
        if (path.endsWith('/params'))
          return respond({ params: { code_upload_access: { permission: 'Everybody' } } });
        if (path.includes('/code/'))
          return respond({ code_info: { data_hash: changed ? 'mismatch' : entry.sha256 } });
        if (path.includes('/smart/')) {
          reads++;
          assert.deepEqual(JSON.parse(atob(decodeURIComponent(path.split('/').pop()))), entry.query.msg);
          return respond({ data: entry.query.path.reduceRight((v, k) => ({ [k]: v }), entry.query.value) });
        }
        return respond({ address: entry.address, contract_info: { code_id: String(entry.codeId) } });
      },
    );
  await page.goto(path);
  const panel = page.locator('#testnets');
  for (const r of records) {
    const tab = panel.locator('[data-select="' + r.network + '"]');
    if ((await tab.getAttribute('aria-pressed')) !== 'true') await tab.press('Enter');
    const section = panel.locator('#' + r.network + '[aria-busy=false]');
    await section.waitFor();
    assert.equal(
      await panel.evaluate((el) => el.querySelector('svg').getAnimations({ subtree: true }).length),
      0,
    );
    const values = await section.locator('[data-answer]').allTextContents();
    if (live) {
      console.log(r.network, await section.locator('[data-block]').textContent(), values);
      for (const value of values) assert.doesNotThrow(() => JSON.parse(value));
    } else
      assert.deepEqual(
        values,
        r.instances.map((x) => JSON.stringify(x.query.value)),
      );
    await fits(panel);
    assert.equal(await panel.locator('[data-current]').count(), r.instances.length);
    const summary = section.locator('summary').first();
    await summary.press('Enter');
    assert.ok(await section.locator('details[open] a').first().isVisible());
    assert.equal(await panel.locator('[data-current].marked').count(), 1);
    await summary.press('Enter');
    await tab.focus();
    await tab.blur();
    if (shots && live)
      for (const [width, theme] of [
        [390, 'light'],
        [1440, 'dark'],
      ]) {
        await page.setViewportSize({ width, height: 1150 });
        if ((await page.locator('html').getAttribute('data-theme')) !== theme)
          await page.locator('#theme').click();
        await panel.screenshot({ path: join(shots, r.network + '-' + width + '-' + theme + '.png') });
      }
  }
  await panel.locator('[data-copy]').press('Enter');
  await panel.getByText('Copied', { exact: true }).waitFor();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  const last = records.at(-1).network;
  assert.equal(new URL(link).searchParams.get('chain'), last);
  await download(page, panel.locator('[data-export]'), last);
  if (shots && live) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const count = await panel.evaluate((el) => {
      const motion = el.querySelector('svg').getAnimations({ subtree: true });
      for (const a of motion) {
        a.pause();
        a.currentTime = 80;
      }
      return motion.length;
    });
    assert.equal(count, records.at(-1).instances.length);
    await panel.locator('figure').screenshot({ path: join(shots, 'platforms-moving.png') });
  }
  if (!live) {
    changed = true;
    await page.goto('about:blank');
    await page.goto(link);
    const section = page.locator('#' + last + '[aria-busy=false]');
    await section.waitFor();
    assert.equal(
      reads,
      records.reduce((sum, r) => sum + r.instances.length, 0),
    );
    assert.ok((await section.locator('[data-live]').allTextContents()).every((v) => v.includes('reset')));
    offline = true;
    await page.locator('[data-refresh]').press('Enter');
    await section.waitFor();
    assert.ok(
      (await section.locator('[data-live]').allTextContents()).every((v) => v.includes('unavailable')),
    );
  }
});
