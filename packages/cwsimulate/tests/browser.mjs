import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { examples } from '../dist/cwsimulate.js';

// Serve only the page, its scripts and the checked fixtures under a test prefix.
const paths = new Map([
  ['tests/index.html', 'text/html'],
  ['tests/scenarios.mjs', 'text/javascript'],
  ['dist/cwsimulate.js', 'text/javascript'],
  ...examples.map(({ id }) => ['dist/artifacts/' + id + '.wasm', 'application/wasm']),
]);
const server = createServer(async (req, res) => {
  const file = req.url.replace(/^\/test-host\//, '');
  if (!paths.has(file)) return res.writeHead(404).end();
  try {
    const data = await readFile(new URL('../' + file, import.meta.url));
    res.writeHead(200, { 'Content-Type': paths.get(file) }).end(data);
  } catch {
    res.writeHead(500).end();
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH });
  const page = await browser.newPage();
  const errors = [];
  const fetched = new Set();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => {
    if (r.ok() && r.url().endsWith('.wasm')) fetched.add(r.url());
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/test-host/tests/index.html`);
  await page.getByRole('button', { name: 'Run Wasm checks' }).click();
  await page.waitForFunction(() => /passed|Failed/.test(document.querySelector('output').value));
  const result = await page.locator('output').textContent();
  assert.deepEqual(errors, []);
  assert.equal(result, '8 Wasm modules passed.');
  assert.equal(fetched.size, 8);
  assert.equal(await page.locator('dt').count(), 6);
  console.log('Chromium', browser.version(), result);
  console.log(await page.locator('dl').innerText());
  if (process.env.CWSIMULATE_SCREENSHOT)
    await page.screenshot({ path: process.env.CWSIMULATE_SCREENSHOT, fullPage: true });
} finally {
  await browser?.close();
  server.close();
}
