import { base as siteBase } from '../../../site.mjs';
// Run after the static build with node --test src/components/studio/studio.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

process.chdir(fileURLToPath(new URL('../../../', import.meta.url)));

test('studio and explorer on the static site', async (t) => {
  const server = await preview({
    outDir: process.env.STUDIO_DIST || './dist',
    server: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const url = 'http://127.0.0.1:' + server.port + siteBase + 'studio/';
  const errors = [];
  async function open(width, path = url) {
    const page = await browser.newPage({
      viewport: { width, height: width === 390 ? 844 : 900 },
      isMobile: width === 390,
      hasTouch: width === 390,
      permissions: ['clipboard-write', 'clipboard-read'],
    });
    page.setDefaultTimeout(12000);
    page.on('pageerror', (e) => {
      errors.push(e.message);
      console.error(e.message);
    });
    page.on('requestfailed', (r) => {
      if (!r.failure()?.errorText.includes('ABORTED')) errors.push(r.url());
    });
    const response = await page.goto(path);
    assert.equal(response.status(), 200);
    await page.waitForSelector('#diagnostic .ok');
    await page.evaluate(() => document.fonts.ready);
    return page;
  }
  async function shot(page, name) {
    const viewport = page.viewportSize();
    // Chromium fullPage can change horizontal scroll inside a narrow timeline.
    // Grow only the height for a long capture and keep the actual device width.
    const longShot = process.env.SHOTS && viewport.width === 390;
    if (longShot) {
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ ...viewport, height });
    }
    await page.evaluate(async () => {
      window.scrollTo(0, 0);
      for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
    });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      name + ' page overflow'
    );
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, name + '.png') });
    if (longShot) await page.setViewportSize(viewport);
    if (await page.locator('.st-track [aria-pressed=true]').isVisible()) {
      await page.waitForFunction(() => {
        const track = document.querySelector('.st-track').getBoundingClientRect();
        const box = document.querySelector('.st-track [aria-pressed=true]').getBoundingClientRect();
        return box.left >= track.left - 1 && box.right <= track.right + 1;
      });
    }
  }
  function controls(p) {
    const wait = async (selector, text) => p.locator(selector).filter({ hasText: text }).first().waitFor();
    const act = (name) =>
      p
        .locator('[data-act="' + name + '"]')
        .first()
        .click();
    const send = async (n) => {
      await p.locator('#call .st-go').click();
      await wait('#trace .st-bar', 'Tx ' + n);
    };
    return { wait, act, send };
  }
  const page = await open(1440);
  const { wait, act, send } = controls(page);
  t.after(async () => {
    if (errors.length) console.error(errors);
  });
  try {
    await shot(page, 'studio-1440');
    assert.equal(await page.locator('.st-track button').count(), 3);
    await wait('.st-highlight', 'count += 1');
    await page.keyboard.press('ArrowLeft');
    await wait('.st-highlight', 'exec #increment');
    await page.keyboard.press('ArrowRight');
    await wait('.st-highlight', 'count += 1');
    // SVG text runs need a separator even when drawn on separate lines.
    for (const link of await page.locator('.st-diagram a').all()) {
      const visible = (await link.textContent()).trim().replace(/\s+/g, ' ');
      assert.ok((await link.getAttribute('aria-label')).includes(visible), visible);
    }
    await page.getByRole('link', { name: 'Inspect contract0' }).press('Enter');
    await wait('#ledger', 'Storage at');
    await page.click('.st-entry a[href*="address=alice"]');
    await wait('#ledger', 'Bank balances');
    await page.click('#ledger a[href*="tx=3"]');
    await page.click('#ledger a[href*="studio/"]');
    await wait('#trace .st-bar', 'Tx 3');
    await page.waitForSelector('#diagnostic .ok');
    await act('compare');
    await wait('#session', 'Results match');
    await shot(page, 'compare');
    await page.keyboard.press('Escape');
    await send(4);
    await wait('.st-diff ins', '3');
    await act('query');
    await page.click('#call .st-go');
    await wait('.st-answer', '3');
    await act('pin');
    await wait('.st-pinned', '3');
    await act('exec');
    await page.selectOption('#method', 'reset');
    await page.fill('[name=arg-count]', '12');
    await page.selectOption('#sender', 'bob');
    await page.fill('#funds', '10 uatom');
    await send(5);
    await wait('#trace', 'Unauthorized');
    await wait('#trace', 'Rolled back');
    await shot(page, 'rollback');
    await act('prev');
    await wait('.st-highlight', 'fail!');
    await act('next');
    await page.click('#pipeline-link');
    await wait('#model', 'increment');
    await page.locator('#model button').filter({ hasText: 'increment' }).click();
    await wait('#output .st-highlight', 'exec_increment_impl');
    await wait('#tree .selected', 'ExecDefn');
    await page.locator('#tree button').filter({ hasText: 'decrement' }).first().click();
    await wait('#output .st-highlight', 'exec_decrement_impl');
    await shot(page, 'pipeline-1440');
    for (const id of ['source-view', 'output']) {
      await page.waitForFunction((id) => {
        const node = document.querySelector('#' + id + ' .st-highlight');
        if (!node) return false;
        const rect = node.getBoundingClientRect();
        const pane = node.closest('.cm-scroller').getBoundingClientRect();
        return rect.top >= pane.top && rect.bottom <= pane.bottom;
      }, id);
    }
    await page.locator('#output .cm-line').filter({ hasText: 'exec_increment_impl' }).last().click();
    await wait('#model .selected', 'increment');
    await page.locator('#source-view .cm-line').filter({ hasText: 'exec #decrement' }).click();
    await wait('#model .selected', 'decrement');
    await page.click('#visual');
    await page.click('.st-head a[href$="explorer/"]');
    await wait('#ledger', 'Unauthorized');
    await page.click('[data-act=rewind][data-value="2"]');
    await wait('.st-pinned b', '1');
    await shot(page, 'explorer-1440');
    await act('branch');
    await wait('#ledger', 'contract0');
    await page.waitForSelector('#chain option[value="1"]', { state: 'attached' });
    await page.click('#ledger a[href*="address=contract0"]');
    await wait('#ledger', 'Storage');
    await wait('.st-entry', 'count');
    await page.click('#ledger a[href*="code=1"]');
    await wait('#ledger', 'SHA-256');
    await page.click('#ledger a[href*="studio/"]');
    await wait('#model', 'count');
    await page.click('#visual');
    await act('exec');
    await page.selectOption('#method', 'increment');
    await send(3);
    await wait('.st-diff ins', '2');
    await page.selectOption('#chain', '0');
    await wait('.st-caution', 'read only');
    await act('latest');
    await wait('#trace', 'Unauthorized');
    await page.selectOption('#mode', 'wasm');
    await wait('#panel .st-bar', 'Release Wasm');
    await page.selectOption('#method', 'increment');
    await send(6);
    await wait('.st-point', 'entry point');
    await wait('.st-diff ins', '4');
    await shot(page, 'wasm');
    await act('session');
    await act('save');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      act('session').then(() => act('export')),
    ]);
    const file = await download.path();
    assert.equal(JSON.parse(readFileSync(file, 'utf8')).chains.length, 3);
    await act('new-chain');
    await page.fill('[name=name]', 'other');
    await page.selectOption('[name=mode]', 'interpreter');
    await page.click('#new-chain .st-go');
    await wait('#panel', 'Deploy Counter');
    await page.selectOption('#examples', 'atomic-swap');
    await wait('#panel', 'Deploy AtomicSwap');
    await send(1);
    await send(2);
    await wait('#trace', 'Committed');
    await wait('.st-wallet', '999,963');
    await page.selectOption('#method', 'withdraw');
    await send(3);
    await wait('.st-wallet', '1,000,000');
    await wait('#trace details', '37 uatom');
    await act('session');
    await act('load');
    await wait('#panel .st-bar', 'Release Wasm');
    await page.selectOption('#chain', '1');
    await wait('#panel .st-bar', 'Interpreter');
    await page.setInputFiles('#upload', file);
    await wait('#panel .st-bar', 'Release Wasm');
    await act('share');
    const shared = await page.inputValue('#session input');
    assert.ok(shared.startsWith(url + '#session='));
    await act('copy-link');
    await wait('#session', 'Copied');
    await page.keyboard.press('Escape');
    const follower = await open(1024, shared);
    await controls(follower).wait('.st-diff ins', '4');
    await follower.close();
    await page.reload();
    await wait('.st-diff ins', '4');
    await page.selectOption('#examples', 'terraswap-factory');
    await wait('#panel', 'Deploy TerraswapFactory');
    await send(7);
    await wait('#call', 'Send #create_pair');
    await act('compare');
    await wait('#session', 'Results match');
    await page.keyboard.press('Escape');
    await send(8);
    await wait('#trace', 'Committed');
    assert.ok((await page.locator('#calls option').count()) >= 5);
    await page.selectOption('#calls', '2');
    await wait('.st-point', 'Depth 2');
    await wait('#diagnostic', 'No diagnostics');
    await wait('#source-view .st-highlight', '#instantiate');
    await shot(page, 'terraswap-wasm');
    await page.selectOption('#denom', 'ubbb');
    await wait('.st-wallet', '1,000,000');
    await send(9);
    await wait('#trace', 'Committed');
    await wait('#call', 'Send #swap');
    await page.fill('[name=arg-max_spread]', '0.001');
    await send(10);
    await wait('#trace', 'Rolled back');
    await page.fill('[name=arg-max_spread]', '0.10');
    await send(11);
    await wait('#trace', 'Committed');
    await wait('#trace details', '36254');
  } catch (e) {
    console.error((await page.locator('main').innerText()).slice(-1900));
    await shot(page, 'failure');
    throw e;
  }
  await page.close();
  for (const width of [1024, 390]) {
    const p = await open(width);
    const { wait, act, send } = controls(p);
    await shot(p, 'studio-' + width);
    if (width === 390) {
      await p.click('#mobile-call .st-go');
      await wait('.st-diff ins', '3');
      await act('prev');
      await wait('.st-highlight', 'exec #increment');
      await shot(p, 'step-390');
      await p.click('#pipeline-link');
      await wait('#tree', 'ExecDefn');
      await p.locator('#output').scrollIntoViewIfNeeded();
      await wait('#output .st-highlight', 'exec_increment_impl');
      await shot(p, 'pipeline-390');
      await p.click('.st-head a[href$="explorer/"]');
      await wait('#ledger', 'contract0');
      await p.click('#ledger a[href*="tx=4"]');
      await wait('#ledger', 'Transaction 4');
      await shot(p, 'explorer-390');
      await p.click('#ledger a[href*="studio/"]');
      await wait('#trace', 'Tx 4');
    } else {
      const editor = p.locator('#source-view .cm-content');
      await editor.fill('contract Broken {');
      await wait('#diagnostic .st-error', /L\d/);
      await shot(p, 'diagnostics-1024');
      await editor.fill(
        'contract Meter {\n  state { n: U32 }\n  #instantiate() { $state.n = 3; }\n  exec #raise() { $state.n += 7; }\n  query #number() -> U32 { return $state.n; }\n}'
      );
      await wait('#diagnostic', 'No diagnostics');
      await wait('#panel', 'Deploy Meter');
      await send(4);
      await send(5);
      await wait('.st-diff ins', '10');
      await p.selectOption('#files', '1');
      await wait('#panel', 'AtomicSwap');
      await p.selectOption('#files', '0');
      await wait('#panel', 'Meter');
      await act('new-file');
      await p.fill('[name=filename]', 'Hello.cws');
      await p.click('#new-file .st-go');
      await wait('#panel', 'Deploy Hello');
      await p.selectOption('#examples', 'terraswap-factory');
      await wait('#panel', 'Deploy TerraswapFactory');
      await send(6);
      await send(7);
      await wait('#trace', 'Committed');
      assert.ok((await p.locator('#calls option').count()) > 5);
      await wait('#diagnostic', 'No diagnostics');
      await shot(p, 'terraswap-interpreter');
      await send(8);
      await wait('#trace', 'Committed');
      await send(9);
      await wait('#trace', 'Committed');
      await wait('#trace details', '36254');
    }
    await p.close();
  }
  const playground = await browser.newPage();
  await playground.goto(url.replace('studio/', 'playground/'));
  await playground.waitForSelector('[data-status=success]');
  await playground.locator('#editor .cm-content').fill('contract Shared { #instantiate() {} }');
  await playground.click('#open-studio');
  await controls(playground).wait('#call', 'Deploy Shared');
  await playground.close();
  const library = await open(1024);
  const actions = controls(library);
  let n = 3;
  for (const id of ['cw20', 'cw721', 'inheritance', 'terraswap-token', 'terraswap-pair']) {
    await library.selectOption('#examples', id);
    await actions.wait('#diagnostic', 'No diagnostics');
    await actions.act('compare');
    await actions.wait('#session', 'Results match');
    await library.keyboard.press('Escape');
    await actions.send(++n);
    await actions.wait('#trace', 'Committed');
    if (!id.startsWith('terraswap')) {
      await actions.send(++n);
      await actions.wait('#trace', 'Committed');
    }
  }
  await library.click('#theme');
  await shot(library, 'light-1024');
  await library.close();
  const failure = await open(
    1024,
    url +
      '#code=' +
      encodeURIComponent(
        [
          'contract Revert {',
          '  state { n: U32 }',
          '  #instantiate() { $state.n = 3; }',
          '  exec #cancel() {',
          '    $state.n += 7;',
          '    fail! "Cancelled";',
          '  }',
          '  query #number() -> U32 { return $state.n; }',
          '}',
        ].join('\n')
      )
  );
  const undo = controls(failure);
  await undo.wait('#call', 'Deploy Revert');
  await undo.send(4);
  await undo.send(5);
  await undo.wait('#trace', 'Rolled back');
  await undo.wait('.st-diff del', '10');
  await undo.wait('.st-diff ins', '3');
  await shot(failure, 'reverted-write');
  await undo.act('query');
  await failure.locator('#call .st-go').press('Enter');
  await undo.wait('.st-answer', '3');
  await failure.close();
  assert.deepEqual(errors, []);
});
