import { O, ok, device, run, tab, shots, finish } from './harness.mjs';

const wait=p=>p.waitForTimeout(350);
const back=async p=>{await p.goBack();await wait(p)};
const heading=(p,name)=>p.getByRole('heading',{name,exact:true}).locator('visible=true').first().isVisible();
const inNote=async p=>!(await p.locator('nav').isVisible());

await run('browser-back',async()=>{const p=await device(true);await p.goto('about:blank');await p.goto(O);await p.waitForTimeout(700);const N=p.locator('nav');
 const start=await p.evaluate(()=>history.length);
 await p.getByText('Welcome to texō').locator('visible=true').first().click();await wait(p);ok(await inNote(p),'a note opens');
 await back(p);ok(await heading(p,'Notes')&&p.url().startsWith(O),'Back goes from a note to the list');
 await tab(p,'Folders');await wait(p);await p.getByRole('button',{name:/^Work/}).locator('visible=true').first().click();await wait(p);
 await N.getByRole('button',{name:'New note'}).click();await wait(p);ok(await inNote(p),'a new note opens');
 await back(p);ok(await heading(p,'Work & Projects'),'Back goes to its folder');
 await back(p);ok(await heading(p,'Folders'),'then to Folders');
 await back(p);ok(await heading(p,'Notes'),'then to Notes');
 await p.getByRole('button',{name:'Settings'}).locator('visible=true').click();await wait(p);await back(p);ok(await heading(p,'Notes'),'Back closes Settings');
 await p.getByText('Welcome to texō').locator('visible=true').first().click();await wait(p);await p.locator('header button').first().click();await wait(p);
 await tab(p,'Checklists');await wait(p);ok(await heading(p,'Checklists'),"texō's own back button and the tabs still work");
 await back(p);ok(await heading(p,'Notes'),'Back goes from Checklists to Notes');
 await p.goForward();await p.waitForTimeout(500);ok(await heading(p,'Notes'),'Forward changes nothing');
 await p.getByText('Welcome to texō').locator('visible=true').first().click();await wait(p);await p.reload();await p.waitForTimeout(1200);ok(await heading(p,'Notes'),'a reload shows the list');
 ok(await p.evaluate(()=>!history.state?.texoDepth),'and leaves no steps behind');
 await back(p);ok(!p.url().startsWith(O),'Back on Notes leaves texō')});

await run('sideways',async()=>{const p=await device(true,{viewport:{width:844,height:390}});await p.goto(O);await p.waitForTimeout(700);
 ok(await p.locator('nav').isVisible()&&!(await p.locator('header').isVisible()),'a phone held sideways keeps the phone layout');await p.screenshot({path:shots+'sideways.png'});
 await p.getByText('Welcome to texō').locator('visible=true').first().click();await wait(p);ok(await p.locator('header').isVisible(),'and opens notes');await p.screenshot({path:shots+'sideways-note.png'});
 await p.setViewportSize({width:1100,height:420});await wait(p);ok(!(await p.locator('nav').isVisible()),'a tablet with its keyboard open keeps the desktop layout');
 const d=await device(false,{viewport:{width:900,height:450}});await d.goto(O);await d.waitForTimeout(700);ok(!(await d.locator('nav').isVisible()),'so does a short window on a computer')});
await finish();
