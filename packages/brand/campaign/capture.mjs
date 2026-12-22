// Run against a local static preview. Every frame comes from a browser interaction.
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

const { chromium } = createRequire(new URL('../../../apps/web/package.json', import.meta.url))('playwright');
const preview = new URL(process.argv[2]);
if (!['localhost', '127.0.0.1'].includes(preview.hostname)) throw Error('Use a local preview');
const root = fileURLToPath(new URL('.', import.meta.url));
const temp = process.env.FRAMES || mkdtempSync(join(tmpdir(), 'cwscript-'));
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const errors = [];
async function open(path, ready) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(new URL(path, preview).href);
  await page.waitForSelector(ready);
  await page.evaluate(() => document.fonts.ready);
  return page;
}
async function still(page, name) {
  const buffer = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  writeFileSync(join(temp, name + '.png'), buffer);
  await sharp(buffer).webp({quality: 93, smartSubsample:true}).toFile(join(root,'screenshots',name + '.webp'));
}
async function record(page, name, actions) {
  const frames = join(temp, name);
  mkdirSync(frames, {recursive:true});
  let n = 0;
  for (const [duration, act] of actions) {
    await act?.();
    const start = performance.now();
    do {
      await page.screenshot({path:join(frames, String(n++).padStart(4,'0')+'.png')});
      const rest = 125 - ((performance.now() - start) % 125);
      await page.waitForTimeout(rest);
    } while (performance.now() - start < duration - 20);
  }
  const file = join(root, 'loops', name + '.webp');
  const ffmpeg = spawnSync('ffmpeg', ['-hide_banner','-loglevel','error','-y','-framerate','8',
    '-i',join(frames,'%04d.png'),'-frames:v',String(n),'-an','-vf','scale=1152:720:flags=lanczos',
    '-c:v','libwebp_anim','-quality','86','-loop','0',file],{stdio:'inherit'});
  if (ffmpeg.status !== 0) throw ffmpeg.error ?? Error('WebP encoding failed');
  if (statSync(file).size >= 3_000_000) throw Error(name + ' exceeds the 3 MB limit');
  const info = await sharp(file,{animated:true}).metadata();
  if (!info.pages || info.pages < 2 || info.loop !== 0) throw Error('Invalid loop');
  console.log(name, n, 'frames captured,', info.pages, 'frames encoded');
}

try {
  const p = await open('studio/', '#diagnostic .ok');
  await p.waitForSelector('.st-diff ins');
  await still(p,'visualizer');
  await record(p,'visualizer',[
    [900], [950,()=>p.keyboard.press('ArrowLeft')], [950,()=>p.keyboard.press('ArrowLeft')],
    [950,()=>p.keyboard.press('ArrowRight')], [1500,()=>p.keyboard.press('ArrowRight')],
  ]);
  await p.click('#pipeline-link');
  await p.locator('#model button').filter({hasText:'increment'}).first().click();
  await p.waitForSelector('#output .st-highlight');
  await still(p,'cwfiddle');
  await p.click('#visual');
  await p.selectOption('#method','reset');
  await p.fill('[name=arg-count]', '12');
  await p.selectOption('#sender','bob');
  await p.click('#call .st-go');
  await p.locator('#trace',{hasText:'Unauthorized'}).waitFor();
  await p.click('.st-head a[href$="explorer/"]');
  await p.locator('#ledger',{hasText:'Unauthorized'}).waitFor();
  await still(p,'explorer');
  await p.close();

  const sim = await open('simulate/?scenario=terraswap', '#cv-receipt strong');
  await still(sim,'cwsimulate');
  await record(sim,'cwsimulate',[
    [1200], [1600,()=>sim.locator('#cv-time').press('ArrowLeft')],
    [1800,()=>sim.locator('#cv-time').press('ArrowRight')],
    [1500,()=>sim.click('[data-view=messages]')],
  ]);
  await sim.close();

  const lesson = await open('academy/','[data-state=mismatch]');
  await still(lesson,'academy');
  const line = lesson.locator('#ac-code .cm-line').filter({hasText:'count = 0'});
  await record(lesson,'academy',[
    [1300], [700,async()=>{
      await line.click();
      await lesson.keyboard.press('End');
      for(let i=0;i<4;i++) await lesson.keyboard.press('ArrowLeft');
    }], [1000,()=>lesson.keyboard.type('1')], [2100,async()=>{
      await lesson.click('#check');
      await lesson.waitForSelector('[data-state=passed]');
    }],
  ]);
  await lesson.close();

  const registry = await open('packages/', '#registry-search');
  await registry.fill('#registry-search','owner');
  await still(registry,'packages');
  if(errors.length) throw Error(errors.join('\n'));
} finally {
  await browser.close();
}
