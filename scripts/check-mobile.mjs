/**
 * check-mobile: opens the built site at five phone and tablet sizes and lists what does not work.
 *
 *   node scripts/check-mobile.mjs [dist] [--verbose] [--all] [--engine webkit|chromium] [--json file] [--shots dir]
 *
 * Needs playwright-core and its browsers, which are not dependencies of this repo: install them anywhere
 * (`npm i playwright-core && npx playwright-core install webkit chromium`) and point PLAYWRIGHT_FROM at
 * that folder. Every outside request is blocked, so no ad is ever loaded. What each rule means:
 * docs/mobile.md. It exits with 1 when something is found.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs'; import http from 'node:http'; import path from 'node:path';
const A=process.argv.slice(2), opt=(k,d)=>{const i=A.indexOf('--'+k);return i<0?d:A[i+1]};
const root=path.resolve(A[0]&&!A[0].startsWith('--')?A[0]:'dist'), engine=opt('engine','webkit'), N=+opt('pages',7), shots=opt('shots');
const req=createRequire((process.env.PLAYWRIGHT_FROM||process.cwd())+'/');
const pw=req('playwright-core');
const mt={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.avif':'image/avif'};
const srv=http.createServer((q,r)=>{let p=path.join(root,decodeURIComponent(q.url.split('?')[0])); if(fs.existsSync(p)&&fs.statSync(p).isDirectory())p=path.join(p,'index.html'); if(!fs.existsSync(p)){r.writeHead(404);return r.end();} r.writeHead(200,{'content-type':mt[path.extname(p)]||'application/octet-stream'}); r.end(fs.readFileSync(p));});
await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const base='http://127.0.0.1:'+srv.address().port;
// pages: home plus one per top-level folder, biggest tables first
const all=[];(function w(d){for(const f of fs.readdirSync(d)){const p=path.join(d,f);if(fs.statSync(p).isDirectory()){if(!/^(_astro|pagefind)$/.test(f))w(p)}else if(f==='index.html'){const s=fs.readFileSync(p,'utf8');if(!/http-equiv="refresh"/.test(s))all.push({u:'/'+path.relative(root,d),t:(s.match(/<table/g)||[]).length*3+(s.match(/<(input|select|textarea)/g)||[]).length*2+s.length/4e4})}}})(root);
all.sort((a,b)=>b.t-a.t); const pick=['/']; const seen=new Set();
for(const x of all){const k=x.u.split('/')[1]; if(x.u!=='/'&&!seen.has(k)&&pick.length<N){seen.add(k);pick.push(x.u)}}
const pages=A.includes('--all')?all.map(x=>x.u):pick;
const SIZES=[[320,568],[390,844],[844,390],[768,1024],[1180,820]];
const out=[]; const add=(rule,page,size,what)=>out.push({rule,page,size,what});
const b=await pw[engine].launch();
try{for(const [w,h] of SIZES){const sz=w+'x'+h, touch=true;
 const ctx=await b.newContext({viewport:{width:w,height:h},hasTouch:touch,isMobile:true,serviceWorkers:'block'});
 await ctx.addCookies([{name:'aw-geo',value:'US',url:base}]);
 await ctx.route(u=>!u.href.startsWith(base),r=>r.abort());
 for(const u of pages){const p=await ctx.newPage(); p.on('pageerror',e=>add('js-error',u,sz,e.message.slice(0,120)));
  await p.goto(base+u,{waitUntil:'load'}); await p.waitForTimeout(120);
  const r=await p.evaluate(()=>{const R=[];const W=document.documentElement.clientWidth;const nm=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\s+/).slice(0,2).join('.'):'')+' "'+(e.getAttribute('aria-label')||e.textContent||'').trim().replace(/\s+/g,' ').slice(0,28)+'"';
   const vis=e=>{const q=e.getBoundingClientRect(),c=getComputedStyle(e);return q.width>1&&q.height>1&&c.visibility!=='hidden'&&+c.opacity>.05&&(!e.checkVisibility||e.checkVisibility())};
   // a header control past the edge (overflow clipped, so the page itself does not scroll), or text not in the middle of its 44px box
   if(W<1024)for(const e of document.querySelectorAll('header a,header button,header summary')){if(e.closest('main')||!vis(e)||e.matches('[class*=skip],[class*=sr-only]')||e.closest('details>:not(summary)'))continue;const q=e.getBoundingClientRect();if(q.bottom<0)continue;let s=e.parentElement;while(s&&!/auto|scroll/.test(getComputedStyle(s).overflowX))s=s.parentElement;if(!s||s===document.body||s===document.documentElement){if(q.right>W+2||q.left<-2)R.push(['header-off-screen',Math.round(q.right-W)+'px '+nm(e)])}
    const g=document.createRange();g.selectNodeContents(e);const t=[...g.getClientRects()].filter(x=>x.width>1&&x.height>1);if(t.length){const o=(Math.min(...t.map(x=>x.top))+Math.max(...t.map(x=>x.bottom)))/2-(q.top+q.bottom)/2;if(Math.abs(o)>5)R.push(['header-off-centre',Math.round(o)+'px '+nm(e)])}}
   const d=document.documentElement, over=Math.max(d.scrollWidth,0)-W;
   if(over>0){const bad=[...document.body.querySelectorAll('*')].filter(e=>{if(!vis(e))return 0;const q=e.getBoundingClientRect();if(q.right<=W+1)return 0;for(let a=e.parentElement;a&&a!==document.body;a=a.parentElement){if(getComputedStyle(a).overflowX!=='visible')return 0}return 1});R.push(['page-sideways',over+'px by '+(bad.length?nm(bad[bad.length-1]):'?')])}
   // clipped content inside overflow hidden
   for(const e of document.querySelectorAll('main *')){if(!vis(e))continue;const c=getComputedStyle(e);if((c.overflowX==='auto'||c.overflowX==='scroll')&&e.scrollWidth-e.clientWidth>1&&!(e.matches('pre,table,code')||e.querySelector('table,pre,svg,canvas'))&&!e.closest('.prose table,pre'))R.push(['inner-sideways',(e.scrollWidth-e.clientWidth)+'px in '+nm(e)])}
   const H=document.querySelector('header'); if(H){const items=[...H.querySelectorAll('a,button,summary,img,svg')].filter(vis).filter(e=>!e.closest('details:not([open]) > :not(summary)')).filter(e=>!e.parentElement.closest('a,button,summary'));
    const boxes=items.map(e=>{const rg=document.createRange();rg.selectNodeContents(e);const q=e.getBoundingClientRect(),t=rg.getBoundingClientRect();let l=Math.min(q.left,t.width?t.left:q.left),r=Math.max(q.right,t.width?t.right:q.right);for(let a=e.parentElement;a&&a!==H;a=a.parentElement)if(getComputedStyle(a).overflowX!=='visible'){const z=a.getBoundingClientRect();l=Math.max(l,z.left);r=Math.min(r,z.right)}return{e,l,r,t:q.top,b:q.bottom}});
    for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const A=boxes[i],B=boxes[j];const ov=Math.min(A.r,B.r)-Math.max(A.l,B.l),ov2=Math.min(A.b,B.b)-Math.max(A.t,B.t);if(ov>2&&ov2>2)R.push(['header-overlap',Math.round(ov)+'px '+nm(A.e)+' / '+nm(B.e)])}
    const hh=H.getBoundingClientRect().height,pos=getComputedStyle(H).position;if((pos==='sticky'||pos==='fixed')&&hh>innerHeight*.25)R.push(['header-tall',Math.round(hh)+'px of '+innerHeight]);
    for(const e of items){const q=e.getBoundingClientRect();if(e.matches('a,button,summary')&&(q.height<43.5||q.width<43.5))R.push(['header-tap',Math.round(q.width)+'x'+Math.round(q.height)+' '+nm(e)])}}
   for(const e of document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]):not([type=color]),select,textarea')){if(vis(e)&&parseFloat(getComputedStyle(e).fontSize)<16)R.push(['input-zoom',getComputedStyle(e).fontSize+' '+nm(e)])}
   for(const e of document.querySelectorAll('main button,main summary,main select,main input,main [role=button],main label:has(input),footer a,footer button,main nav a')){if(!vis(e))continue;if(e.matches('input')&&e.closest('label'))continue;if(e.matches('label')&&!e.querySelector('input[type=checkbox],input[type=radio]'))continue;if(e.matches('select')&&parseFloat(getComputedStyle(e).minHeight)>=24)continue;if(e.matches('a')&&getComputedStyle(e).display==='inline'&&e.parentElement.matches('p,li,td,dd,span,small,div')){const o=[...e.parentElement.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join('').replace(/[\s·|,/•-]/g,'');if(o.length>6)continue}const q=e.getBoundingClientRect();if(q.height<23.5||q.width<23.5)R.push(['small-tap',Math.round(q.width)+'x'+Math.round(q.height)+' '+nm(e)])}
   for(const e of document.querySelectorAll('main p,main li,main td')){if(vis(e)&&e.textContent.trim().length>40&&parseFloat(getComputedStyle(e).fontSize)<12){R.push(['tiny-text',getComputedStyle(e).fontSize+' '+nm(e)]);break}}
   for(const e of document.querySelectorAll('main button')){if(vis(e)&&/copy/i.test(e.className+e.textContent+(e.getAttribute('aria-label')||'')+[...e.attributes].map(a=>a.name).join())&&e.getBoundingClientRect().height<43.5)R.push(['copy-tap',Math.round(e.getBoundingClientRect().height)+'px '+nm(e)])}
   {let sum=0;const names=[];for(const e of document.querySelectorAll('body *')){const c=getComputedStyle(e);if((c.position==='fixed'||c.position==='sticky')&&vis(e)){const q=e.getBoundingClientRect();if(q.width>=innerWidth*.9&&q.height<innerHeight*.9&&(c.position==='fixed'||c.top!=='auto'&&parseFloat(c.top)<=1)){if(e.matches('thead,tr,th'))continue;if([...names].some(n=>n.contains(e)))continue;if(q.top<2||q.bottom>innerHeight-2){sum+=q.height;names.push(e)}}}}
    if(sum>innerHeight*.28)R.push(['bars-cover',Math.round(sum)+'px of '+innerHeight+': '+names.map(nm).join(' + ').slice(0,90)])}
   const vp=document.querySelector('meta[name=viewport]')?.content||'';if(!/width=device-width/.test(vp)||/user-scalable=no|maximum-scale=1(?!\d)/.test(vp))R.push(['viewport-meta',vp]);
   return R;});
  r.forEach(([rule,what])=>add(rule,u,sz,what));
  if(w<1024){const z=await p.evaluate(async()=>{const R=[];document.documentElement.style.scrollBehavior='auto';const fix=()=>[...document.querySelectorAll('body *')].filter(e=>{const c=getComputedStyle(e);return(c.position==='fixed'||c.position==='sticky')&&e.getBoundingClientRect().width>=innerWidth*.9&&e.getBoundingClientRect().height>1&&e.getBoundingClientRect().height<innerHeight*.8&&c.visibility!=='hidden'&&c.display!=='none'});
    const h=[...document.querySelectorAll('main h2[id],main section[id] > h2')].at(1);if(h){const t=h.id?h:h.closest('[id]');location.hash=t.id;await new Promise(r=>setTimeout(r,80));const q=h.getBoundingClientRect();if(q.top>=-80&&q.top<innerHeight){const cov=fix().filter(e=>!e.contains(h)).reduce((m,e)=>{const b=e.getBoundingClientRect();return b.top<5?Math.max(m,b.bottom):m},0);if(q.top<cov-2)R.push(['anchor-hidden',Math.round(cov-q.top)+'px of "'+h.textContent.trim().slice(0,30)+'" under the header'])}}
    scrollTo(0,1e7);await new Promise(r=>setTimeout(r,80));const l=[...document.querySelectorAll('footer a,footer p')].filter(e=>e.getBoundingClientRect().height>1).at(-1);if(l){const q=l.getBoundingClientRect();for(const e of fix()){const b=e.getBoundingClientRect();if(!e.contains(l)&&!l.contains(e)&&b.bottom>innerHeight-2&&b.top<q.bottom-2)R.push(['end-covered',Math.round(q.bottom-b.top)+'px of the footer under '+e.className])}}
    scrollTo(0,0);history.replaceState(null,'',location.pathname);return R});z.forEach(([rule,what])=>add(rule,u,sz,what))}
  if(u==='/'){const tr=p.locator('#search-trigger');if(await tr.count()&&await tr.isVisible()){await tr.click();await p.waitForTimeout(700);
    const sr=async()=>p.evaluate(()=>{const d=document.getElementById('search-modal');if(!d.open)return null;const q=d.getBoundingClientRect();const c=[...d.querySelectorAll('button')].filter(e=>/close/i.test(e.textContent+(e.getAttribute('aria-label')||''))&&e.getBoundingClientRect().height>1)[0];const z=c&&c.getBoundingClientRect();return{t:q.top,b:q.bottom-innerHeight,l:q.left,r:q.right-innerWidth,c:z?Math.round(z.height):0,cb:z?z.bottom-q.bottom:0}});
    const q=await sr();if(!q)add('search-open',u,sz,'did not open');else{if(!q.c)add('search-no-close',u,sz,'no visible close button');else if(q.c<43.5&&true)add('search-close-small',u,sz,q.c+'px');if(q.b>1||q.l<0||q.r>0)add('search-off-screen',u,sz,JSON.stringify(q));
     const inp=p.locator('#search-modal input').first();if(await inp.count()){await inp.fill('guide');await p.waitForTimeout(900);const q2=await sr();if(q2&&(q2.b>1||q2.cb>1))add('search-off-screen',u,sz,'with results '+JSON.stringify(q2));if(shots)await p.screenshot({path:path.join(shots,sz+'-search.png')})}
     await p.keyboard.press('Escape');await p.waitForTimeout(80);if(await sr()){await p.keyboard.press('Escape');await p.waitForTimeout(80)}if(await sr())add('search-escape',u,sz,'');await p.evaluate(()=>document.getElementById('search-modal').open&&document.getElementById('search-modal').close())}}}
  // menus: every header details / popover toggle
  if(u==='/'||u===pages[1]){
   const menus=p.locator('header details:visible > summary'); const n=await menus.count(); let any=n>0;
   for(let i=0;i<n;i++){const s=menus.nth(i); if(!await s.isVisible())continue;
    const st=()=>s.evaluate(e=>e.parentElement.open); const nm=await s.evaluate(e=>({n:(e.getAttribute('aria-label')||e.textContent||'').trim(),c:e.parentElement.className}));
    const tag=nm.n||'(no name)'; if(!nm.n)add('menu-no-name',u,sz,nm.c);
    await s.click({timeout:2000}).catch(()=>add('menu-open',u,sz,tag)); if(!await st()){add('menu-open',u,sz,tag);continue}
    await p.waitForTimeout(250);
    const m=await s.evaluate(e=>{const P=[...e.parentElement.children].find(x=>x!==e&&getComputedStyle(x).display!=='none'&&x.getBoundingClientRect().height>1);if(!P)return null;const q=P.getBoundingClientRect(),c=getComputedStyle(P);const links=[...P.querySelectorAll('a,button')].filter(x=>x.getBoundingClientRect().height>1);const last=links.at(-1);let reach=true;if(last){last.scrollIntoView({block:'nearest'});const z=last.getBoundingClientRect();reach=z.top>=-1&&z.bottom<=innerHeight+1;const hit=document.elementFromPoint(z.left+z.width/2,z.top+z.height/2);if(reach&&hit&&!last.contains(hit)&&!hit.contains(last))reach='covered by '+hit.tagName+'.'+hit.className}
     return{l:q.left,r:q.right-innerWidth,b:q.bottom-innerHeight,reach,pageScroll:scrollY,small:links.filter(x=>x.getBoundingClientRect().height<43.5).length,n:links.length,minh:Math.min(...links.map(x=>x.getBoundingClientRect().height)),nowrap:P.scrollWidth-P.clientWidth}});
    if(shots&&u==='/'&&i===n-1)await p.screenshot({path:path.join(shots,sz+'-menu.png')});
    if(m){if(m.l<-1||m.r>1)add('menu-off-side',u,sz,tag+` left ${Math.round(m.l)} right +${Math.round(m.r)}`);if(m.b>1)add('menu-too-tall',u,sz,tag+` ${Math.round(m.b)}px below the screen`);if(m.reach!==true)add('menu-last-item',u,sz,tag+' '+m.reach);if(m.small)add('menu-tap',u,sz,`${tag} ${m.small}/${m.n} rows under 44px, smallest ${Math.round(m.minh)}`);if(m.nowrap>1)add('menu-sideways',u,sz,tag+' '+m.nowrap)}
    await p.evaluate(()=>scrollTo(0,0)); await p.keyboard.press('Escape'); await p.waitForTimeout(60); if(await st())add('menu-escape',u,sz,tag); else if(!await s.evaluate(e=>document.activeElement===e))add('menu-focus-return',u,sz,tag);
    if(!await st())await s.click().catch(()=>{}); await p.waitForTimeout(60);
    const pt=await s.evaluate(e=>{const P=[...e.parentElement.children].find(x=>x!==e);const q=P.getBoundingClientRect();return[[4,innerHeight-6],[innerWidth-4,innerHeight-6],[4,q.top+20],[innerWidth/2,innerHeight-6]].find(([x,y])=>!(x>=q.left&&x<=q.right&&y>=q.top&&y<=q.bottom))});
    if(!pt)add('menu-no-outside',u,sz,tag); else {await p.evaluate(()=>document.addEventListener('click',e=>{if(e.target.closest('a'))e.preventDefault()},{capture:true,once:true}));await p.touchscreen.tap(pt[0],pt[1]); await p.waitForTimeout(80); if(await st())add('menu-tap-outside',u,sz,tag);}
    await s.evaluate(e=>{e.parentElement.open=false});
   }
   if(!any&&w<768){const nav=await p.evaluate(()=>{const H=document.querySelector('header');const a=H?[...H.querySelectorAll('nav a')].filter(e=>{const q=e.getBoundingClientRect();return q.width>1&&q.height>1}):[];const off=a.filter(e=>{const q=e.getBoundingClientRect();return q.right>innerWidth+2});const bar=document.querySelector('header nav');return{total:a.length,off:off.length,btn:H?H.querySelectorAll('button[aria-expanded],button[popovertarget]').length:0}});add('info-no-details-menu',u,sz,JSON.stringify(nav))}
  }
  if(shots&&u==='/')await p.screenshot({path:path.join(shots,sz+'.png')});
  await p.close();}
 await ctx.close();
 const c2=await b.newContext({viewport:{width:w,height:h},hasTouch:true,isMobile:true});await c2.addCookies([{name:'aw-geo',value:'DE',url:base}]);await c2.route(u=>!u.href.startsWith(base),r=>r.abort());const q=await c2.newPage();await q.goto(base+'/');await q.waitForTimeout(400);
 const k=await q.evaluate(()=>{const c=document.querySelector('#cookie-consent,[data-consent-root]');if(!c)return null;const bs=[...c.querySelectorAll('button')].filter(e=>e.getBoundingClientRect().height>1&&getComputedStyle(e).visibility!=='hidden'&&e.checkVisibility());if(!bs.length)return null;const R=[];for(const e of bs){e.scrollIntoView({block:'nearest'});const z=e.getBoundingClientRect();const t=(e.textContent||'').trim().slice(0,20);if(getComputedStyle(e).display==='inline'||e.closest('p'))continue;if(z.bottom>innerHeight+1||z.top<-1||z.left<0||z.right>innerWidth)R.push('off screen: '+t);if(z.height<43.5)R.push(Math.round(z.height)+'px '+t)}return R});
 if(k)k.forEach(x=>add(/^off/.test(x)?'consent-off':'consent-tap','/',sz,x)); if(k&&shots)await q.screenshot({path:path.join(shots,sz+'-consent.png')});await c2.close();}}finally{await b.close();srv.close();}
const c={};out.forEach(x=>{const k=x.rule;(c[k]??=new Map()).set(x.what.replace(/^\d+(px|x\d+)?\s*/,''),x)});
if(opt('json'))fs.writeFileSync(opt('json'),JSON.stringify({pages,out}));
console.log(path.basename(path.dirname(root))+` (${engine}, ${pages.length} pages): `+(Object.entries(c).map(([k,m])=>k+' '+out.filter(x=>x.rule===k).length).join(', ')||'clean'));
if(A.includes('--verbose'))for(const[k,m]of Object.entries(c))for(const x of [...m.values()].slice(0,5))console.log('   ',k,'|',x.page,x.size,'|',x.what);
if(out.some(x=>!x.rule.startsWith('info-')))process.exitCode=1;
