// Build both sizes from the same plate and an excerpt in a runnable example.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { grammar, themes } from '../../grammar/index.mjs';
import sharp from 'sharp';

const web = createRequire(new URL('../../../apps/web/package.json', import.meta.url));
const { chromium } = web('playwright');
const { createHighlighter } = await import(web.resolve('shiki'));
const local = path => fileURLToPath(new URL(path,import.meta.url));
const read = path => readFileSync(local(path),'utf8');
const data = (path,type) => 'data:'+type+';base64,'+readFileSync(local(path)).toString('base64');
const plates = JSON.parse(read('../plates.json'));
const rows = [
  ['home','CWScript','A language for writing smart contracts for CosmWasm 1.5.','Tally','exec #increment',3,68,'tour/'],
  ['messages','Message handlers','Each handler declares the message it accepts and the change it makes.','Notebook','exec #set_note',3,69,'tour/#notebook'],
  ['state','Storage maps','A check-in adds one visit for the sender. Each address has its own count.','Visits','exec #check_in',3,74,'tour/#visits'],
  ['query','Queries','A caller can check a reading against a limit without changing the reading.','Reading','query #above',3,75,'tour/#reading'],
  ['types','Optional inputs','The limit defaults to 10. A caller can still set it to zero.','Limit','#instantiate',4,52,'tour/#limit'],
  ['tests','Owner permissions','Only the owner can reset the counter. A rejected request leaves the count intact.','examples/Counter','if $info.sender',3,49,'tour/#counter'],
  ['playground','Contract calls','Remote asks a second contract to add one to its count.','Remote','exec #increment',4,50,'tour/#remote'],
  ['compiler','CWScript and Rust','The compiler turns a query into a Rust message type and the code to handle it.','Tally','query #count',3,52,'rust/'],
  ['errors','Error replies','A contract can ask for a reply when a message fails and save the error.','Callback','reply.error rejected',3,69,'language/reply/'],
  ['inception','Contract events','A check-in publishes the visitor’s address and seat number.','Attendance','exec #arrive',4,53,'tour/#attendance'],
  ['versions','Contract instances','Each new counter starts with its own count and owner.','examples/Counter','$state.count = count',2,49,'learn/owner/'],
  ['examples','CWScript tour','Run ten contracts in the browser, starting with a counter you can edit.','Tally','#instantiate',3,64,'tour/'],
];
const fonts = ['regular','bold','italic','bolditalic'].map(style=>{
  const path='../../../apps/web/public/fonts/berkeleymono-'+style+'-webfont.woff2';
  return existsSync(local(path)) ? '@font-face{font-family:BM;font-style:'+(style.includes('italic')?'italic':'normal')+';font-weight:'+(style.includes('bold')?'700':'400')+';src:url('+data(path,'font/woff2')+')}' : '';
}).join('');
const css = `
${fonts}
@font-face{font-family:Figtree;src:url(${data(web.resolve('@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2'),'font/woff2')});font-weight:100 900}
*{box-sizing:border-box}body{margin:0;color:#f4f4f4;background:#1b1b1b;font-family:BM,ui-monospace,monospace;--line:#535353;--muted:#c5c5c5}
.light{background:#faf7f1;color:#222;--muted:#393733;--line:#bcb4a7}
header,footer,section,main{display:flex;align-items:center}
header{height:87px;padding:0 46px;gap:15px;font-size:22px}
header img{height:51px}header div{margin-left:auto;color:var(--muted);font-size:20px}
header b{font-weight:400;color:#ff7700}.light header b{color:#b94e00}
header i{margin:0 16px;color:var(--line);font-style:normal}
.plate{display:block;width:100%;height:323px;object-fit:cover}
main{height:220px;padding:0 46px;gap:36px}
section{width:48%;display:block}
h1{font-size:44px;line-height:1.1;letter-spacing:-.05em;margin:0 0 14px}
p{font:450 27px/1.26 Figtree;letter-spacing:-.017em;margin:0;color:var(--muted);text-wrap:pretty}
article{min-width:0;flex:1;padding-left:34px;border-left:1px solid var(--line)}
pre{font:24px/1.37 BM,monospace;margin:0;background:none!important;white-space:pre}
code{font:inherit}footer{display:none}
.tall header{height:140px;padding:0 60px}
.tall header img{height:72px}
.tall header div{font-size:26px}
.tall header .site{display:none}
.tall .plate{height:520px}
.tall main{display:block;height:568px;padding:46px 60px 0}
.tall section{width:auto}
.tall h1{font-size:76px;letter-spacing:-.055em;margin-bottom:20px}
.tall p{font-size:42px;line-height:1.2;max-width:44ch}
.tall article{padding:30px 0 0;border:0;border-top:1px solid var(--line);margin-top:32px}
.tall pre{font-size:39px}
.tall footer{height:122px;margin:0 60px;border-top:1px solid var(--line);display:flex;justify-content:space-between;font-size:26px;color:var(--muted)}
footer span{font-weight:bold;color:#ff7700}.light footer span{color:#b94e00}
`;
const h=await createHighlighter({langs:[grammar],themes:Object.values(themes)});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const page=await browser.newPage();
const index=[];
try {
  for (const [i,[plate,title,body,sample,start,length,y,path]] of rows.entries()) {
    const scene=plates.find(r=>r.section===plate);
    const file=(sample.includes('/')?'':'reference/src/')+sample+'.cws';
    const lines=read('../../../apps/web/samples/'+file).split('\n');
    const at=lines.findIndex(line=>line.trimStart().startsWith(start));
    if(at<0)throw Error('Missing excerpt from '+file);
    const indent=lines[at].length-lines[at].trimStart().length;
    const code=lines.slice(at,at+length).map(line=>line.slice(indent)).join('\n');
    const light=i%3===1;
    const html=h.codeToHtml(code,{lang:'cws',theme:light?themes.light:themes.dark});
    const number=String(i+1).padStart(2,'0');
    const name=number+'-'+plate;
    index.push({name,title,body,source:file,line:at+1,code,alt:scene.alt,url:'https://cwscript.com/'+path});
    for(const [width,height] of [[1200,630],[1080,1350]]) {
      await page.setViewportSize({width,height});
      await page.setContent(`<!doctype html><style>${css}</style><body class="${light?'light':''} ${height>width?'tall':''}">
        <header><img src="${data('../lockup'+(light?'-light':'')+'.svg','image/svg+xml')}">
        <div><span class="site">cwscript.com<i>/</i></span>Plate <b>${number}</b> of ${rows.length}</div></header>
        <img class="plate" src="${data('../'+scene.file,'image/webp')}" style="object-position:50% ${y}%">
        <main><section><h1>${title}</h1><p>${body}</p></section><article>${html}</article></main>
        <footer>${sample.split('/').pop()}.cws<span>cwscript.com</span></footer>`);
      await page.evaluate(async()=>{
        await document.fonts.ready;
        for(const tag of ['h1','pre']){
          const el=document.querySelector(tag);
          const fit=()=>el.scrollWidth<=el.clientWidth && (tag!=='h1'||el.clientHeight<parseFloat(getComputedStyle(el).lineHeight)*1.5);
          while(!fit()&&parseInt(getComputedStyle(el).fontSize)>15)el.style.fontSize=(parseInt(getComputedStyle(el).fontSize)-1)+'px';
          if(!fit())throw Error('Overflow in '+el.innerText);
        }
        const bounds=document.querySelector('main').getBoundingClientRect();
        if(['section','article'].some(s=>document.querySelector(s).getBoundingClientRect().bottom>bounds.bottom-12)) throw Error('Text outside card');
      });
      const shot=await page.screenshot();
      const basename=name+'-'+width+'x'+height;
      if(process.env.PROOFS)writeFileSync(process.env.PROOFS+'/'+basename+'.png',shot);
      await sharp(shot).webp({quality:91,smartSubsample:true}).toFile(local('cards/'+basename+'.webp'));
    }
  }
  writeFileSync(local('cards/index.json'),JSON.stringify(index,null,2)+'\n');
} finally {await browser.close();h.dispose()}
