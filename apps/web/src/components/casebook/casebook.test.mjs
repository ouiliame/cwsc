import assert from 'node:assert/strict';
import { test } from 'node:test';
import { join } from 'node:path';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

const cases = {
  anchor: [
    ['Settle interest', 'Committed', 'Yield reserve (uusd)', '20,000', '16,000'],
    ['Liquidate loan', 'Committed', 'Yield reserve (uusd)', '16,000', '19,198'],
    ['Redeem aUST', 'Committed', 'Alice’s uusd', '0', '100,307'],
  ],
  terraswap: [
    ['Minimum 992', 'Committed', 'Bob (uccc)', '10,000', '10,992'],
    ['Minimum 993', 'Rolled back', 'Bob (uccc)', '10,000', '10,000'],
  ],
  astroport: [
    ['Offer 10,000', 'Committed', 'Bob (uccc)', '10,000', '19,867'],
    ['Offer 100,000', 'Committed', 'Bob (uccc)', '10,000', '100,511'],
  ],
  mars: [
    ['Price 7', 'Committed', 'Bob’s uusdc', '7,000', '1,507'],
    ['Price 8', 'Cannot liquidate healthy position', 'Debt in uusdc', '6,132', '6,132'],
    ['Withdraw at 7', 'Committed', 'Bob’s uosmo', '0', '862'],
  ],
  mirror: [
    ['Mint', 'Committed', 'Debt in SYN', 'Absent', '666,666'],
    ['Withdraw early', 'Outstanding debt', 'Locked uusd', '1,000,000', '1,000,000'],
    ['Burn', 'Committed', 'Debt in SYN', '666,666', '0'],
    ['Withdraw', 'Committed', 'Debt in SYN', '0', 'Absent'],
  ],
  'dao-dao': [
    ['Carol votes', 'No voting power', 'Yes weight', '0', '0'],
    ['Alice votes', 'Committed', 'Yes weight', '0', '2'],
    ['Execute', 'Committed', 'Meeting day', 'Unset', 'Tuesday'],
    ['Failed batch', 'Missing key', 'Proposal 4', 'passed', 'passed'],
  ],
};

test('Casebook transactions run the source ports and preserve the recorded block boundaries', async (t) => {
  const server = await preview({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  t.after(() => server.stop());
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const url = 'http://127.0.0.1:' + server.port + base + 'casebook/';
  const page = await browser.newPage();
  page.setDefaultTimeout(16000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const fits = async () => {
    await page.evaluate(() => document.fonts.ready);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url());
  };
  const shots = process.env.CASEBOOK_SHOTS;
  async function capture(name, selector) {
    if (shots) await page.locator(selector).screenshot({ path: join(shots, name + '.png') });
  }

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    await page.goto(url);
    await fits();
    assert.equal(await page.locator('nav[aria-label="Application case studies"] a').count(), 6);
    await capture('index-' + width, 'main');
    for (const [id, trials] of Object.entries(cases)) {
      await page.goto(url + id + '/');
      await fits();
      assert.equal(page.workers().length, 0);
      if (id === 'anchor') {
        const model = page.locator('.reserve');
        const summary = model.getByRole('status');
        const reading = (key) => model.locator('[data-reading=' + key + ']').textContent();
        assert.equal(await reading('change'), '-1,369.8');
        assert.ok(
          await model
            .locator('.upper')
            .evaluate(
              (label) => label.offsetHeight <= Math.ceil(parseFloat(getComputedStyle(label).lineHeight)),
            ),
        );
        assert.match(await summary.innerText(), /day 113/);
        await capture('reserve-' + width, '.reserve');
        const path = () => model.locator('.line').getAttribute('d');
        const start = await path();
        for (const input of await model.getByRole('slider').all()) {
          await input.press('ArrowLeft');
          assert.notEqual(await path(), start);
          await input.press('ArrowRight');
          assert.equal(await path(), start);
        }
        await model.locator('[name=target]').press('Home');
        assert.match(await summary.innerText(), /grows/);
        await model.locator('[name=loans]').press('Home');
        assert.equal(await reading('end'), '423');
        await model.getByRole('button').press('Enter');
        await page.waitForFunction(
          () => document.querySelector('.reserve [data-reading=change]').textContent === '-1,369.8',
        );
        assert.equal(await path(), start);
      }
      const desk = page.locator('.case-run');
      await desk.locator('.case-output').waitFor();
      assert.equal(await desk.locator('[aria-pressed=true]').textContent().then(s => s.trim()), trials[0][0]);
      for (const [label, result, name, before, after] of trials) {
        await desk.getByRole('button', { name: label, exact: true }).press('Enter');
        await page.waitForSelector('.case-run[aria-busy=false]');
        const status = await desk.getByRole('status').innerText();
        assert.ok(status.includes(result), label + ' · ' + status);
        const row = desk.locator('tbody tr').filter({ hasText: name });
        assert.deepEqual(await row.locator('td').allTextContents(), [before, after], label);
        if (status.includes('Rolled back')) assert.equal(await desk.locator('.changed').count(), 0);
        assert.ok(await desk.locator('ol li').count());
        if (label === 'Minimum 993') {
          assert.match(await desk.locator('[data-gallery]').getAttribute('href'), /p.minimum=993/);
          assert.match(await desk.locator('ol').textContent(), /assert_minimum_receive/);
        }
        if (label === 'Failed batch') assert.match(await desk.locator('tbody').innerText(), /Tuesday/);
        await fits();
      }
      await capture(id + '-' + width, '.case-run');
      await desk.locator('summary').press('Enter');
      await desk.locator('ol').waitFor();
      await fits();
      if (shots) {
        await page.locator('#theme').click();
        await capture(id + '-light-' + width, '.case-run');
        if (id === 'anchor') await capture('reserve-light-' + width, '.reserve');
        await page.locator('#theme').click();
      }
    }
  }
  assert.deepEqual(errors, []);
});
