import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'astro';
import { chromium } from 'playwright';
import { base } from '../../../site.mjs';

const output = process.env.FIDDLE_SHOTS;
const pages = readdirSync('dist', { recursive: true }).filter(p => p.endsWith('index.html'))
  .map(p => ({ path: p.slice(0,-10), html: readFileSync(join('dist', p),'utf8') }))
  .filter(p => !p.html.includes('http-equiv="refresh"') && !/^(studio|explorer)\//.test(p.path));
const pictures = new Map([['','home'],['start/cwscript/','start'],['learn/owner/','owner'],
  ['language/maps/','maps'],['chains/','chains'],['ports/','ports'],['packages/ownership/','ownership']]);

async function payload(page) {
  return page.evaluate(() => {
    const media = new Set(Array.from(document.querySelectorAll('img[loading=lazy]'), image => image.currentSrc));
    const entries = [...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')];
    return entries.reduce((total,e) => total + (media.has(e.name) ? 0 : e.decodedBodySize), 0);
  });
}

test('all inline contracts run on the static site', async t => {
  const server = await preview({ server: { host:'127.0.0.1',port:0 },logLevel:'error' });
  t.after(() => server.stop());
  const origin = 'http://127.0.0.1:' + server.port + base;
  const browser = await chromium.launch({ executablePath:process.env.CHROMIUM_PATH });
  t.after(() => browser.close());
  const failures = [];
  const results = [];
  for (const width of [1440,390]) {
    const mobile = width === 390;
    // A fresh context also clears the module map, which survives CDP cache disabling.
    for (const {path,html} of pages) {
      const page = await browser.newPage({ viewport:{width,height:mobile ? 844 : 900}, isMobile:mobile, hasTouch:mobile });
      page.setDefaultTimeout(5500);
      page.on('pageerror', error => failures.push([page.url(),error.message]));
      page.on('response', response => { if (response.status() >= 400) failures.push([response.url(),response.status()]); });
      let workers = 0;
      page.on('worker',() => workers++);
      async function shot(name, fullPage = false) {
        if (output) await page.screenshot({ path:join(output,name+'-'+width+'.png'),fullPage,animations:'disabled' });
      }
      await page.goto(origin + path);
      await page.evaluate(() => document.fonts.ready);
      const bytes = await payload(page);
      const count = html.match(/class="fiddle"/g)?.length ?? 0;
      const log = {width,path,bytes,count,receipts:[]};
      results.push(log);
      if (bytes >= 900000 || !bytes) failures.push([path,width,bytes]);
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) failures.push([path,width,'overflow']);
      if (workers) failures.push([path,'eager worker']);
      if (pictures.has(path)) {
        await shot(pictures.get(path));
        if (output && !path) {
          await page.evaluate(async () => {
            await Promise.all([...document.images].filter(i => i.loading === 'lazy').map(img => {
              img.loading = 'eager';
              return img.decode();
            }));
          });
          await shot('home-full',true);
        }
      }
      for (const editor of await page.locator('.fiddle').all()) {
        const sample = await editor.getAttribute('data-sample');
        const button = editor.locator('button.recommended');
        const source = await editor.locator('[data-source]').inputValue();
        const link = await editor.locator('[data-base]').getAttribute('href');
        assert.equal(source,decodeURIComponent(link.split('#code=')[1]),sample);
        await editor.evaluate(e => e.scrollIntoView({block:'center'}));
        const height = await editor.evaluate(e => e.offsetHeight);
        if (mobile) await button.tap();
        else await button.press('Enter');
        await editor.locator('[data-result]').evaluate(async result => {
          for (let i=0; i<240 && !result.closest('.fiddle').dataset.status; ++i)
            await new Promise(resolve => requestAnimationFrame(resolve));
        });
        if (await editor.evaluate(e => e.offsetHeight) !== height) failures.push([path,sample,'resized',width]);
        const status = await editor.getAttribute('data-status');
        const result = await editor.locator('[data-result]').innerText();
        const receipt = {sample,status,result};
        log.receipts.push(receipt);
        const denied = ['examples/Counter','Envelope','story/Relay'].includes(sample) && /^#(reset|record)/.test(result);
        if (status !== (denied ? 'failed' : 'ok') || !await editor.locator('[data-trace]').innerText()) failures.push([path,width,receipt]);
        if (['learn/owner/','language/maps/',''].includes(path)) await shot(pictures.get(path)+'-run');
      }
      assert.equal(log.receipts.length,count,path);
      if (count && workers !== 1) failures.push([path,workers,'workers']);
      await page.close();
    }
    const rows = results.filter(r => r.width === width);
    const largest = rows.reduce((a,b) => a.bytes > b.bytes ? a : b);
    console.log({width, pages:rows.length,interactive:rows.filter(r => r.count).length,
      embeds:rows.reduce((n,r) => n+r.count,0),largest:largest.path,bytes:largest.bytes});
    if (output) writeFileSync(join(output,'measurements.json'),JSON.stringify(results,null,2));
  }
  assert.deepEqual(failures,[]);
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(6000);
  await page.goto(origin + 'learn/owner/');
  const editor = page.locator('.fiddle').first();
  await editor.locator('.fd-line select').selectOption('alice');
  await editor.locator('button.recommended').click();
  await page.waitForSelector('.fiddle[data-status=ok]');
  assert.equal(JSON.parse(await editor.locator('[data-state]').innerText()).count,0);
  await page.goto(origin + 'learn/atomic-swap/');
  const before = await editor.locator('[data-state]').innerText();
  await editor.locator('[data-inputs]').click();
  await editor.locator('[name=funds]').fill('[{"denom":"uosmo","amount":"11"}]');
  await editor.locator('[type=submit]').click();
  await page.waitForSelector('.fiddle[data-status=failed]');
  assert.match(await editor.locator('[data-result]').innerText(), /WrongPayment/);
  assert.equal(await editor.locator('[data-state]').innerText(), before);
  await editor.locator('[data-inputs]').click();
  await editor.locator('[name=funds]').fill('[{"denom":"uosmo","amount":"12"}]');
  await editor.locator('[type=submit]').click();
  await page.waitForSelector('.fiddle[data-status=ok]');
  assert.notEqual(await editor.locator('[data-state]').innerText(), before);

  await page.goto(origin);
  await page.locator('.tool-menu summary').press('Enter');
  assert.equal(await page.locator('.tool-menu[open] a').count(),6);
  if (output) await page.screenshot({path:join(output,'menu-1440.png')});
  await page.keyboard.press('Escape');
  assert(await page.locator('.tool-menu summary').evaluate(e => document.activeElement === e));
  await page.locator('#theme').click();
  if (output) await page.screenshot({path:join(output,'light-1440.png')});
  const field = editor.locator('[data-source]');
  const draft = (await field.inputValue()).replace('+= 1','+= 5');
  await field.fill(draft);
  await page.waitForSelector('.fiddle[data-status=ok]');
  await editor.locator('button.recommended').press('Enter');
  await page.waitForFunction(() => document.querySelector('[data-state]').textContent.includes('12'));
  await editor.locator('[data-inputs]').click();
  await editor.locator('[name=handler]').selectOption('instantiate/instantiate');
  await editor.locator('[name=args]').fill('{"start":42}');
  await editor.locator('[type=submit]').click();
  await page.waitForFunction(() => document.querySelector('[data-state]').textContent.includes('42'));
  await field.fill('contract {');
  await page.waitForSelector('.fiddle[data-status=error]');
  await field.fill(draft.replace('#increment','#raise'));
  await editor.locator('[data-id="exec/raise"]').waitFor();
  await editor.locator('.fd-restart').click();
  await editor.locator('[data-id="exec/increment"]').waitFor();
  await field.fill(draft);
  await editor.locator('[data-base]').click();
  await page.waitForSelector('#diagnostic .ok');
  assert.match(await page.locator('#source-view .cm-content').innerText(),/\+= 5/);
  await page.close();

  const phone = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await phone.goto(origin + 'learn/overview/?from=old#bookmark');
  await phone.waitForURL(origin + 'start/cwscript/?from=old#bookmark');
  await phone.locator('#menu-open').tap();
  await phone.locator('#mobile summary').filter({hasText:'Tools'}).tap();
  assert.equal(await phone.locator('#mobile details[open]').filter({hasText:'CWFiddle'}).locator('a').count(),6);
  if (output) await phone.screenshot({path:join(output,'menu-390.png')});
  await phone.keyboard.press('Escape');
  await phone.locator('#theme').tap();
  await phone.locator('button.recommended').tap();
  await phone.waitForSelector('.fiddle[data-status=ok]');
  if (output) await phone.screenshot({path:join(output,'light-390.png')});
  await phone.close();

  const plain = await browser.newPage({javaScriptEnabled:false});
  await plain.goto(origin+'start/cwscript/');
  assert(await plain.locator('.fiddle pre').isVisible());
  assert.match(await plain.locator('.fiddle pre').innerText(),/contract Counter/);
  assert(!await plain.locator('.fiddle textarea').first().isVisible());
});
