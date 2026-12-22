import { base as siteBase } from '../../../site.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { preview } from 'astro';
import { chromium } from 'playwright';

process.chdir(fileURLToPath(new URL('../../../', import.meta.url)));

test('built CWScript playground', async t => {
  assert.ok(readFileSync('dist/generated/bundle.js').equals(readFileSync('../../packages/compiler/dist/browser/cwsc.js')),
    'Rebuild the site after changing the compiler');
  mkdirSync('.cache', { recursive: true });
  const scratch = mkdtempSync('.cache/playground-');
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());

  const errors = [];
  const url = 'http://127.0.0.1:' + server.port + siteBase + 'playground/';
  async function open(width) {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, hasTouch: width < 500, isMobile: width < 500,
      permissions: ['clipboard-write', 'clipboard-read'],
    });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector('[data-status=success]');
    assert.equal(page.workers().length, 0);
    await page.click('#compile');
    await page.waitForSelector('[data-status=success]');
    assert.equal(page.workers().length, 1);
    return page;
  }
  async function copy(page, bar) {
    await page.locator('.pg-' + bar + '-bar [data-copy]').click();
    return page.evaluate(() => navigator.clipboard.readText());
  }
  const page = await open(1440);
  const cli = '../../packages/compiler/dist/cwsc.js';
  const input = join(scratch, 'contract.cws');
  const options = await page.locator('#example option').evaluateAll(nodes =>
    nodes.map(x => ({ value: x.value, source: x.dataset.source })));
  assert.ok(options.length > 1);
  for (const { value, source } of options) {
    await t.test(value + ' matches both CLI files', async () => {
      await page.selectOption('#example', value);
      await page.waitForSelector('.playground:not([data-status=pending])');
      assert.notEqual(await page.locator('.playground').getAttribute('data-status'), 'error',
        await page.locator('#diagnostics').textContent());
      assert.equal(await copy(page, 'source'), source);
      writeFileSync(input, source);
      const manifest = execFileSync('bun', [cli, 'build', input], { encoding: 'utf8' }).trim();
      await page.locator('#rust-tab').click();
      assert.equal(await copy(page, 'output'), readFileSync(join(dirname(manifest), 'src/lib.rs'), 'utf8'));
      await page.locator('#cargo-tab').click();
      assert.equal(await copy(page, 'output'), readFileSync(manifest, 'utf8'));
    });
  }

  await t.test('a syntax error after a non-BMP character keeps its column', async () => {
    const code = 'contract Test {\n  #instantiate() {}\n  /* 𐐷 */ ~\n}';
    await page.goto(url + '#code=' + encodeURIComponent(code));
    await page.waitForSelector('[data-status=error]');
    const line = page.locator('#editor .cm-line').nth(2);
    assert.equal(await line.locator('.cm-lintRange-error').first().textContent(), '~');
    await page.selectOption('#example', 'SmallCounter');
    await page.waitForSelector('[data-status=success]');
  });

  await t.test('a query write is marked at the CLI position', async () => {
    const code = [
      'contract Counter {',
      '  state { count: U32 }',
      '  #instantiate() { $state.count = 0; }',
      '  query #count() -> U32 {',
      '    $state.count += 1;',
      '    return $state.count;',
      '  }',
      '}',
    ].join('\n');
    writeFileSync(input, code);
    const result = spawnSync('bun', [cli, 'check', input], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /:5:5: error: Queries cannot modify \$state/);
    await page.locator('#editor .cm-content').focus();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(code);
    await page.keyboard.press('Control+Enter');
    await page.waitForSelector('[data-status=error]');
    assert.equal(await page.locator('#diagnostics strong').innerText(), 'error 5:5');
    const line = page.locator('#editor .cm-line').nth(4);
    assert.equal(await line.locator('.cm-lintRange-error').innerText(), '$state');
    await page.locator('#diagnostics button').click();
    assert.equal(await page.evaluate(() => getSelection().toString()), '$state');
    await page.locator('#reset').click();
    await page.waitForSelector('[data-status=success]');
    assert.equal(await page.locator('.cm-lintRange').count(), 0);
  });

  await t.test('phone tabs and share links preserve edits', async () => {
    const phone = await open(390);
    await phone.locator('#editor .cm-content').focus();
    await phone.keyboard.insertText('// café + 50% & #\n');
    await phone.waitForSelector('[data-status=success]');
    const source = await copy(phone, 'output');
    assert.match(source, /^\/\/ café \+ 50% & #\n/);
    await phone.locator('#share').tap();
    const shared = await phone.evaluate(() => navigator.clipboard.readText());
    assert.equal(new URLSearchParams(new URL(shared).hash.slice(1)).get('code'), source);
    await phone.reload();
    await phone.waitForSelector('[data-status=success]');
    assert.equal(await copy(phone, 'output'), source);
    await phone.locator('#cargo-tab').tap();
    assert.match(await copy(phone, 'output'), /cosmwasm-std/);
    await phone.locator('#cargo-tab').focus();
    await phone.keyboard.press('ArrowLeft');
    assert.ok(await phone.locator('#rust').isVisible());
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 390);
  });
  assert.deepEqual(errors, []);
});
