import assert from 'node:assert/strict';
import { test } from 'node:test';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

test('Tour instructions produce the advertised state, queries and events', async t => {
  const server = await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.goto('http://127.0.0.1:' + server.port + base + 'tour/');
  assert.equal(await page.locator('.step .fiddle').count(), 10);

  // Wait for the worker after each click, even when two consecutive results are identical.
  async function send(sample, name, { args, sender } = {}) {
    const lab = page.locator('[data-sample="' + sample + '"]');
    if (sender) await lab.locator('.fd-line select').selectOption(sender);
    if (args) {
      await lab.locator('[data-inputs]').click();
      assert((await lab.locator('[name=handler]').inputValue()).endsWith('/' + name));
      await lab.locator('[name=args]').fill(JSON.stringify(args));
      await lab.locator('button[type=submit]').click();
    } else {
      await lab.locator('.fd-buttons').getByText('#' + name, { exact: true }).click();
    }
    await lab.and(page.locator('[data-status]:not([aria-busy])')).waitFor();
    return lab.evaluate(root => ({
      state: JSON.parse(root.querySelector('[data-state]').innerText),
      result: root.querySelector('[data-result]').innerText.trim().split(/\s+/).slice(1).join(' '),
      trace: root.querySelector('[data-trace]').innerText,
    }));
  }

  await send('Tally', 'increment');
  assert.equal((await send('Tally', 'increment')).state.count, 2);
  assert.equal((await send('Reading', 'above')).result, 'true');
  assert.equal((await send('Reading', 'above', { args: { limit: 7 } })).result, 'false');
  assert.deepEqual((await send('Limit', 'instantiate', { args: {} })).state, { explicit: false, limit: 10 });
  assert.deepEqual((await send('Limit', 'instantiate', { args: { limit: 0 } })).state, { explicit: true, limit: 0 });
  assert.equal((await send('Notebook', 'set_note')).state.note, 'First note');
  const args = { text: 'Second note' };
  assert.equal((await send('Notebook', 'set_note', { args })).state.note, args.text);
  assert.equal((await send('Votes', 'yes')).result, '2');
  await send('Visits', 'check_in', { sender: 'alice' });
  assert.deepEqual((await send('Visits', 'check_in', { sender: 'bob' })).state.visits, { alice: 1, bob: 1 });
  assert.match((await send('Attendance', 'arrive')).trace, /wasm-checked_in .*seat=7/);
  const rejected = await send('examples/Counter', 'reset');
  assert.equal(rejected.result, 'Unauthorized');
  assert.equal(rejected.state.count, 7);
  assert.equal((await send('examples/Counter', 'reset', { sender: 'alice' })).state.count, 0);
  const self = await send('Envelope', 'record');
  assert.match(self.trace, /rollback/);
  assert.equal(self.state.memo, 'First note');
  assert.equal((await send('Remote', 'value')).result, '0');
  await send('Remote', 'increment');
  assert.equal((await send('Remote', 'value')).result, '1');
});
