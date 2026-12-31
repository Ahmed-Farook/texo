// Runs the built app in Chromium against a stand-in for Supabase, so no test touches the real cloud.
import http from 'http'; import fs from 'fs'; import path from 'path'; import crypto from 'crypto'; import os from 'os';
const { chromium } = await import('playwright');
const root=path.resolve(import.meta.dirname,'../../dist'), shots=path.resolve(import.meta.dirname,'../../test-results')+'/';fs.mkdirSync(shots,{recursive:true});
// The same headers as the real website
const csp=JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname,'../../vercel.json'),'utf8')).headers[0].headers[0].value;
const mime={'.webmanifest':'application/manifest+json','.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{let p=path.join(root,decodeURIComponent(new URL(q.url,'http://x').pathname).replace(/^\/s\/(?=assets|excalidraw)/,'/')); if(!fs.existsSync(p)||fs.statSync(p).isDirectory())p=root+'/index.html'; r.setHeader('content-type',mime[path.extname(p)]||'application/octet-stream'); r.setHeader('Content-Security-Policy',csp); if(flags.newerPage&&p.endsWith('index.html'))return r.end(flags.newerPage); fs.createReadStream(p).pipe(r)});
await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const O='http://127.0.0.1:'+srv.address().port;
// ---- stand-in cloud
const users=new Map(), sessions=new Map(), db={notes:[],folders:[],shared_notes:[]}; const mails=[]; const flags={failDelete:false,failPut:false,newerPage:'',noteLimit:null};
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const pub=u=>({id:u.id,aud:'authenticated',role:'authenticated',email:u.email,user_metadata:u.meta,app_metadata:{},created_at:new Date().toISOString()});
const mk=u=>{const sid=crypto.randomUUID();const at=`${b64({alg:'HS256',typ:'JWT'})}.${b64({sub:u.id,sid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})}.sig`;sessions.set(sid,u);return{access_token:at,refresh_token:sid,token_type:'bearer',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user:pub(u)}};
const who=q=>{try{const p=JSON.parse(Buffer.from((q.headers().authorization||'').split('.')[1],'base64url'));return{u:sessions.get(p.sid),sid:p.sid}}catch{return{}}};
const addUser=(email,pw)=>{const u={id:crypto.randomUUID(),email,pw,meta:{}};users.set(email,u);return u};
/** What the cloud gets instead of the password (see src/utils/login.ts) */
const loginCode=(pw,email)=>'Tx2-'+crypto.pbkdf2Sync(pw,'texo-login:'+email,600000,32,'sha256').toString('base64');
const passwordsSeen=[];
const cors={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'};
async function cloud(route){const q=route.request(),url=new URL(q.url()),m=q.method();
 const out=(s,b)=>route.fulfill({status:s,headers:cors,contentType:'application/json',body:b===undefined?'':JSON.stringify(b)});
 if(m==='OPTIONS')return out(200,{});
 const p=url.pathname, body=q.postData()?JSON.parse(q.postData()):null; if(body?.password)passwordsSeen.push(body.password);
 if(p==='/auth/v1/token'){ if(url.searchParams.get('grant_type')==='password'){const u=users.get(body.email);return u&&u.pw===body.password?out(200,mk(u)):out(400,{code:'invalid_credentials',error_code:'invalid_credentials',msg:'Invalid login credentials'})}
  const u=sessions.get(body.refresh_token);return u?out(200,mk(u)):out(400,{error_code:'refresh_token_not_found',msg:'Invalid Refresh Token'})}
 if(p==='/auth/v1/signup'){const u=addUser(body.email,body.password);Object.assign(u.meta,body.data||{});return out(200,mk(u))}
 if(p==='/auth/v1/recover'){mails.push({email:body.email,to:url.searchParams.get('redirect_to')});return out(200,{})}
 const{u,sid}=who(q);
 if(p==='/auth/v1/user'){ if(!u)return out(403,{error_code:'session_not_found',msg:'Session not found'});
  if(m==='PUT'){ if(flags.failPut)return route.abort(); if(body.password){ if(body.password===u.pw)return out(422,{error_code:'same_password',msg:'New password should be different from the old password.'});u.pw=body.password; for(const[k,v]of sessions)if(v===u&&k!==sid)sessions.delete(k)} Object.assign(u.meta,body.data||{})}
  return out(200,pub(u))}
 if(p==='/auth/v1/logout'){sessions.delete(sid);return out(204)}
 if(p==='/rest/v1/rpc/delete_user'){for(const t in db)db[t]=db[t].filter(x=>x.user_id!==u?.id);users.delete(u?.email);return out(204)}
 if(p==='/rest/v1/rpc/server_time_ms')return out(200,Date.now());
 if(p==='/rest/v1/rpc/get_shared_note'){const r=db.shared_notes.find(x=>x.slug===body.p_slug);return out(200,r?[{title:r.title,content:r.content,strokes:r.strokes}]:[])}
 const t=p.match(/^\/rest\/v1\/(\w+)$/)?.[1];
 if(db[t]){ const like=(v,pat)=>new RegExp('^'+pat.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/%/g,'.*')+'$','s').test(v);
  const f=[...url.searchParams].filter(([k])=>!['select','order','limit','columns','on_conflict'].includes(k));
  const match=r=>r.user_id&&u&&r.user_id===u.id&&f.every(([k,v])=>{const i=v.indexOf('.'),op=v.slice(0,i),x=v.slice(i+1);return op==='eq'?String(r[k])===x:op==='gt'?Number(r[k])>Number(x):op==='like'?like(r[k],x):true});
  if(m==='GET'){let r=db[t].filter(match);if(url.searchParams.get('limit'))r=r.slice(0,+url.searchParams.get('limit'));return out(200,r)}
  if(m==='POST'){if(t==='notes'&&flags.noteLimit)for(const r of[].concat(body)){flags.sent=(flags.sent||0)+1;if(r.content.length>flags.noteLimit.bytes)return out(400,{code:'P0001',message:'limit',hint:flags.noteLimit.hint})} for(const r of[].concat(body)){ if(t==='shared_notes'&&(!u||r.user_id!==u.id))return out(403,{message:'rls'}); if(t==='shared_notes'&&JSON.stringify(r).length>5*1024*1024)return out(400,{code:'P0001',message:'too big',hint:'share_too_big'}); if(t!=='shared_notes'&&!u)return out(401,{message:'jwt'}); const row={...r,...(t!=='shared_notes'&&{user_id:u.id}),server_updated_at:Date.now(),created_at:r.created_at??new Date().toISOString()};const i=t==='shared_notes'?-1:db[t].findIndex(x=>x.id===r.id);i<0?db[t].unshift(row):Object.assign(db[t][i],row)}return out(201)}
  if(m==='PATCH'){const r=db[t].filter(match);r.forEach(x=>Object.assign(x,body));return out(200,r)}
  if(m==='DELETE'){ if(flags.failDelete)return route.abort(); db[t]=db[t].filter(x=>!match(x));return out(204)}}
 return out(404,{message:'?'+p})}
// ---- helpers
const br=await chromium.launch({executablePath:process.env.TEXO_CHROMIUM_PATH||undefined});
let pass=0,fail=0;const ok=(c,n)=>{c?pass++:fail++;console.log(c?'ok  ':'FAIL',n)};
const errs=[];const ext=new Set(),cons=new Set();
async function device(phone=false,options={}){const c=await br.newContext({serviceWorkers:'block',...(phone?{viewport:{width:390,height:844},hasTouch:true,isMobile:true}:{viewport:{width:1280,height:860}}),colorScheme:'light',permissions:['clipboard-read','clipboard-write'],...options});await c.route('**/*.supabase.co/**',cloud);await c.routeWebSocket(/supabase\.co/,()=>{});await c.route('https://api.github.com/**',r=>r.abort());await c.route('https://raw.githubusercontent.com/**',r=>r.abort());c.on('request',r=>{const u=r.url();if(!u.startsWith(O)&&!u.startsWith('data:')&&!u.startsWith('blob:')&&!u.includes('supabase.co')&&!u.includes('github'))ext.add(u)});const p=await c.newPage();p.on('console',m=>{if(m.type()==='error')cons.add(m.text().slice(0,200))});p.setDefaultTimeout(9000);p.on('pageerror',e=>errs.push(e.message));p.phone=phone;return p}
const dlg=p=>p.getByRole('dialog');
async function openAuth(p){ if(await dlg(p).isVisible().catch(()=>false))return; if(p.phone){const go=p.getByRole('button',{name:/Account and sync|Sign in to sync/}).locator('visible=true').first();if(!(await go.isVisible()))await p.getByRole('button',{name:/^Settings/}).locator('visible=true').click();await go.click()} else await p.locator('header button').filter({has:p.locator('svg.lucide-cloud,svg.lucide-cloud-off,svg.lucide-cloud-alert,svg.lucide-check-circle,svg.lucide-circle-check')}).first().click();await dlg(p).waitFor()}
async function signIn(p,e,pw,goto=true){ if(goto){await p.goto(O);await p.waitForTimeout(700)} await openAuth(p);await p.getByPlaceholder('you@example.com').fill(e);await p.getByPlaceholder('••••••••').fill(pw);await dlg(p).getByRole('button',{name:'Sign In'}).last().click();await p.waitForTimeout(1500)}
async function guestNo(p){const b=p.getByRole('button',{name:/Keep separate/i}).first(); if(await b.isVisible().catch(()=>false))await b.click()}
async function newNote(p,text){ if(p.phone)await p.getByRole('button',{name:'New note',exact:true}).click();else await p.getByRole('button',{name:/new note/i}).first().click();if(p.phone){await p.waitForTimeout(900);await p.evaluate(()=>{const e=[...document.querySelectorAll('.ProseMirror')].find(x=>x.getClientRects().length);e.focus();const r=document.createRange();r.selectNodeContents(e);r.collapse(false);const g=getSelection();g.removeAllRanges();g.addRange(r)});await p.keyboard.press('Enter')}else await p.locator('.ProseMirror').first().click();await p.keyboard.type(text);await p.waitForTimeout(2600)}
const sees=(p,t)=>p.getByText(t).locator('visible=true').first().waitFor({timeout:7000}).then(()=>true,()=>false);
const closeAuth=async p=>{ if(await dlg(p).isVisible().catch(()=>false))await dlg(p).locator('button').first().click()};
function link(u){const s=mk(u);return `${O}/#access_token=${s.access_token}&expires_at=${s.expires_at}&expires_in=3600&refresh_token=${s.refresh_token}&token_type=bearer&type=recovery`}
async function reset(p,u,pw,{key,without}={}){await p.goto('about:blank');await p.goto(link(u));await p.getByLabel('New password',{exact:true}).fill(pw);await p.getByLabel('New password again').fill(pw);if(key!==undefined)await p.getByLabel('Recovery key').fill(key);if(without)await p.getByRole('button',{name:"I don't have my recovery key"}).click();await p.getByRole('button',{name:'Save new password'}).click();await p.waitForTimeout(900)}
async function unlock(p,s){await openAuth(p);const f=dlg(p).locator('form input[type=password]').first();await f.fill(s);await f.press('Enter');await p.waitForTimeout(1500)}
async function T(n,f){try{await f()}catch(e){ok(false,n+': '+e.message.split('\n').slice(0,3).join(' | '));for(const c of br.contexts())for(const p of c.pages())await p.screenshot({path:shots+`err-${n}-${Math.random().toString(36).slice(2,5)}.png`}).catch(()=>{})} for(const c of br.contexts())await c.close()}
const only=process.argv[2];const run=(n,f)=>(!only||only===n)&&T(n,f);


const boards=u=>db.notes.filter(n=>n.user_id===u.id);
const canvas=async p=>{const c=p.locator('.excalidraw canvas.interactive').first();await c.waitFor({timeout:15000});await p.waitForTimeout(500);return c.boundingBox()};
async function rect(p,x,y,w=150,h=90,key='r'){const b=await canvas(p);await p.locator(`.excalidraw [data-testid="toolbar-${{r:'rectangle',o:'ellipse',a:'arrow'}[key]}"]`).first().evaluate(e=>e.click());await p.mouse.move(b.x+x,b.y+y);await p.mouse.down();await p.mouse.move(b.x+x+w/2,b.y+y+h/2,{steps:4});await p.mouse.move(b.x+x+w,b.y+y+h,{steps:4});await p.mouse.up();await p.waitForTimeout(150)}
const scene=p=>p.evaluate(async()=>{const dbs=await indexedDB.databases();const out=[];for(const d of dbs){const o=await new Promise(r=>{const q=indexedDB.open(d.name);q.onsuccess=()=>r(q.result)});for(const s of o.objectStoreNames){const v=await new Promise(r=>{const q=o.transaction(s).objectStore(s).getAll();q.onsuccess=()=>r(q.result)});out.push(JSON.stringify(v))}o.close()}return out.join('')+JSON.stringify(localStorage)});
const side=(p,n)=>p.locator('aside').getByRole('button',{name:new RegExp('^'+n)}).click();
const tab=(p,n)=>p.locator('nav').getByRole('button',{name:n,exact:true}).click();
const has=(txt,re)=>re.test(txt);



/** Call at the end of each test file: prints the result and fails the run if anything went wrong. */
async function finish(){console.log(`${pass} passed, ${fail} failed; page errors:`,[...new Set(errs)],'outside:',[...ext].slice(0,6),'console:',[...cons].slice(0,6));await br.close();srv.close();if(fail||errs.length||!pass)process.exitCode=1}
export { loginCode, passwordsSeen, srv, O, fs, users, db, mails, flags, addUser, br, ok, device, dlg, openAuth, signIn, guestNo, newNote, sees, closeAuth, link, reset, unlock, run, boards, canvas, rect, scene, side, tab, shots, errs, ext, cons, finish };
