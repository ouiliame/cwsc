import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

test('testnet page handles changed state, missing contracts, resets and unreachable nodes', async t => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 375, height: 812 } });
  const dist = resolve(process.env.SITE_DIST ?? 'apps/web/dist');
  const read = file => readFileSync(resolve(dist, file));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let mode = 'live';
  await page.route('**/*', async route => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname === 'site.test') {
      if (pathname === '/') return route.fulfill({
        contentType: 'text/html', body: read('build/testnet-deployments/index.html'),
      });
      if (pathname.startsWith('/_astro/')) return route.fulfill({ path: resolve(dist, pathname.slice(1)) });
      return route.abort();
    }
    if (mode === 'down') return route.abort();
    const chain_id = mode === 'reset' ? 'different' : 'woofnet-6';
    const respond = json => route.fulfill({ json, headers: { 'access-control-allow-origin': '*' } });
    if (pathname.endsWith('/latest')) return respond({ block: { header: { chain_id, height: '999999999' } } });
    if (pathname.endsWith('/params')) return respond({ params: { code_upload_access: { permission: 'Everybody' } } });
    if (pathname.endsWith('/contract/example')) {
      if (mode === 'missing') return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' } });
      return respond({ address: 'example', contract_info: { code_id: '1' } });
    }
    if (pathname.endsWith('/code/1')) return respond({ code_info: { data_hash: mode === 'replaced' ? 'b' : 'a' } });
    if (pathname.endsWith('/smart/eyJjb3VudCI6e319')) return respond({ data: 9 });
    return route.abort();
  });
  await page.goto('https://site.test/');
  const row = page.locator('[data-network="woofnet-6"]');
  await row.evaluate(el => {
    const article = document.createElement('article');
    article.dataset.instance = JSON.stringify({
      address: 'example', codeId: 1, sha256: 'a', query: { msg: { count: {} }, path: [], value: 8 },
    });
    article.innerHTML = '<div data-live id="test-value"></div>';
    el.append(article);
  });
  for (const scenario of ['live', 'missing', 'replaced', 'reset', 'down', 'live']) {
    mode = scenario;
    await page.getByRole('button', { name: 'Refresh live state' }).click();
    await page.waitForSelector('.testnets button:enabled');
    const value = await page.locator('#test-value').textContent();
    if (scenario === 'live') assert.equal(value, '9');
    else assert.match(value, scenario === 'down' ? /unavailable/ : /reset/);
  }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
});
