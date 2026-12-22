import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

process.chdir(fileURLToPath(new URL('../../../',import.meta.url)));
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const survey = read('src/content/chains/_checks.json');
const excerpts = read('src/content/ports/_excerpts.json');
const contracts = '../../contracts/ports/';
const folders = (section) => readdirSync('dist/' + section, { withFileTypes:true })
  .filter(file => file.isDirectory()).map(file => file.name).sort();
function projects(path = '') {
  const files = readdirSync(contracts + path, { withFileTypes:true });
  if (files.some(f => f.name === 'LICENSE')) return [path];
  return files.filter(f => f.isDirectory() && !['build','target','node_modules','.git'].includes(f.name))
    .flatMap(f => projects(path ? path+'/'+f.name : f.name));
}

test('every chain and port has a page and the sampled checker settings agree with the CLI', () => {
  const cli = read('../../packages/compiler/src/cli/chains.json');
  assert.deepEqual(folders('chains'), survey.chains.map(c => c.slug).sort());
  const directories = projects().sort();
  assert.deepEqual(Object.keys(excerpts).sort(), directories);
  assert.deepEqual(folders('ports'), directories.map(dir => dir.split('/').pop()).sort());
  for (const network of survey.chains) {
    const profile = cli.find(c => c.id === network.id);
    assert.equal(profile.scope,network.scope,network.id);
    assert.equal(profile.version,network.version,network.id);
    assert.deepEqual(profile.capabilities?.split(',') ?? [], network.capabilities,network.id);
    if (profile.version) assert.deepEqual(profile.limits ?? null,network.limits,network.id);
    if (network.matched) assert.ok(profile.aliases.includes(network.testnet));
  }
});

// These are the deliberate failures in the ports' default scenarios. A
// timeline that rendered with every transaction rejected would be misleading.
const rejected = {
  'fixed-multisig':[3,5], 'group-hooks':[4,6], 'staking-shares':[8], 'liquid-hub':[8],
  'linear-stream':[2,4], 'lottery-tickets':[3,6,9], 'nft-escrow':[4,6], 'mirror-mint':[3,5],
  'name-resolver':[5,7], 'mars-credit':[14], 'dao-dao':[4,5,8,10,14,17],
};
test('chain and port simulations work in the static site', async t => {
  const server = await preview({ server:{ host:'127.0.0.1',port:0 },logLevel:'error' });
  t.after(() => server.stop());
  const origin = 'http://127.0.0.1:' + server.port + base;
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const paths = ['ports','chains'].flatMap(section => [section, ...folders(section).map(p => section+'/'+p)]);
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const failures = [];
  page.on('pageerror', e => failures.push([page.url(), e.message]));
  page.on('response', r => {
    if (r.status() >= 400 && !r.url().includes('/fonts/')) failures.push([r.url(),r.status()]);
  });
  let embeds = 0;
  for (const path of paths) {
    try {
      await page.setViewportSize({width:1380,height:900});
      await page.goto(origin + path + '/');
      const root = page.locator('.port-run, .fiddle');
      const shots = process.env.PORT_SHOTS;
      const capture = async (label, locator) => {
        if (shots && ['ports/dao-dao','ports/terraswap','ports/swaprouter','chains/osmosis','chains','ports'].includes(path)) {
          const options = { path:shots+'/'+path.replace('/','-')+'-'+label+'.png' };
          if (locator) await locator.screenshot(options);
          else await page.screenshot(options);
        }
      };
      await capture('intro');
      if (path === 'chains' || path === 'ports') {
        const links = await page.locator('article a').evaluateAll(items => items.map(a => a.href));
        for (const item of folders(path)) assert.ok(links.includes(origin+path+'/'+item+'/'), item);
      }
      if (path === 'chains/sei') {
        assert.match(await page.locator('article').innerText(),/accepted 8 of 8/);
        await page.locator('.releases summary').click();
        assert.match(await page.locator('.releases').innerText(),/DAO DAO voting/);
      }
      assert.equal(await root.count(), Number(path!=='chains'));
      if (path==='chains') continue;
      const custom = await root.getAttribute('data-id');
      const run = root.locator(custom ? '[data-start]' : 'button.recommended');
      const wait = async () => {
        await page.waitForFunction(() => {
          const node = document.querySelector('.port-run, .fiddle');
          return !node.hasAttribute('aria-busy') && !!node.dataset.status;
        },null,{timeout:65000});
        assert.equal(await root.getAttribute('data-status'),'ok',await root.innerText());
        embeds++;
      };
      if (!(await root.locator('[data-history]').count())) await run.press('Enter');
      await wait();
      if (!custom) {
        assert.match(await root.locator('[data-state]').innerText(), /"count":\s*8/);
      } else if (await root.locator('[data-history]').count()) {
        const verify = async id => {
          const errors = await root.locator('[data-bars] button').evaluateAll(bars =>
            bars.flatMap((bar,i) => bar.hasAttribute('data-failed') ? [i+1] : []));
          assert.deepEqual(errors,rejected[id] ?? [],id);
        };
        const id = await run.getAttribute('data-scenario-id') ?? custom;
        await verify(id);
        if (id==='terraswap-route') {
          const payout = root.locator('[data-parameters] input').last();
          await payout.fill('993');
          await payout.press('Tab');
          await wait();
          assert.match(await root.locator('[data-event]').innerText(),/Rejected/);
          assert.match(await root.locator('[data-readings]').innerText(),/10000\b/);
          assert.match(await root.locator('[data-gallery]').getAttribute('href'),/=993\b/);
        }
        if (id==='dao-dao') {
          for (const [n,expected] of [[10,/No voting power/],[11,/Unset/],[12,/Tuesday/],[17,/Missing key[\s\S]*Tuesday/],[18,/closed/]]) {
            await root.locator('[data-bars] button').nth(n-1).click();
            assert.match(await root.locator('[data-frame]').innerText(),expected);
          }
          await root.locator('[data-back]').click();
          if (path==='ports/dao-dao') {
            const studio = await browser.newPage();
            await root.locator('[data-studio]').waitFor({state:'visible'});
            await studio.goto(await root.locator('[data-studio]').evaluate(link => link.href));
            await studio.locator('#chains').getByText('Workshop',{exact:false}).first().waitFor({state:'attached',timeout:30000});
            await studio.close();
          }
        }
        const selector = root.locator('[data-scenario]');
        if (await selector.count()) {
          await selector.selectOption({index:1});
          await wait();
          await verify(await selector.inputValue());
        }
      } else {
        assert.ok((await root.locator('[data-status]').innerText()).length);
        if (path==='ports/swaprouter') {
          const status = root.locator('[data-status]');
          assert.match(await status.innerText(), /"amount": "20"/);
          // Bob has only 10 uosmo left. A second trade from Bob would fail
          // on insufficient funds before reaching the minimum payout check.
          await root.locator('[data-sender]').selectOption('alice');
          const input = root.locator('[data-input]');
          const original = await input.inputValue();
          await input.fill(original.replace('"20"','"21"'));
          await root.locator('[data-send]').click();
          await page.locator('.port-run[data-status="rejected"]').waitFor();
          assert.match(await status.innerText(),/Mock output below minimum/);
          await input.fill('{');
          await root.locator('[data-editor] summary').click();
          await root.locator('[data-apply]').click();
          assert.match(await status.innerText(),/Check the JSON/);
          await input.fill(original);
          await root.locator('[data-apply]').click();
          await wait();
          assert.match(await status.innerText(),/"original_sender": "alice"/);
          await root.locator('[data-restart]').click();
          await wait();
          assert.match(await status.innerText(),/"original_sender": "bob"/);
        }
      }
      await capture('run',root);
      await page.setViewportSize({width:375,height:812});
      await capture('mobile',root);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile overflow');
      if (path==='ports/dao-dao') await capture('comparison',page.locator('.compare'));
      console.log(path,custom ?? 'counter',embeds);
    } catch (e) { failures.push([path,e.message.slice(0,450)]); }
  }
  assert.deepEqual(failures,[]);
});
