import { O, ok, device, run, tab, shots, finish } from './harness.mjs';

await run('tabs',async()=>{const p=await device(true);await p.goto(O);await p.waitForTimeout(700);const N=p.locator('nav');const vis=t=>p.getByText(t,{exact:true}).locator('visible=true').count();
 const mk=async t=>{await N.getByRole('button',{name:'New note'}).click();await p.waitForTimeout(400);await p.locator('.ProseMirror h1').locator('visible=true').first().click({clickCount:3});await p.keyboard.type(t);await p.waitForTimeout(500);await p.locator('header button').first().click();await p.waitForTimeout(300)};
 await mk('Loose note');ok(await p.locator('button[aria-pressed]').locator('visible=true').count()===0,'no folder filters');
 await tab(p,'Folders');await p.waitForTimeout(300);await p.screenshot({path:shots+'tab-folders.png'});await p.getByRole('button',{name:/^Work/}).locator('visible=true').first().click();await p.waitForTimeout(300);
 ok(await p.getByRole('heading',{name:/^Work/}).isVisible(),'folder has its own title');ok(await N.locator('[aria-current=page]').innerText()==='Folders','Folders tab stays selected');
 await mk('Work note');ok(await vis('Work note')===1&&await vis('Loose note')===0,'+ in a folder adds to it');await p.screenshot({path:shots+'tab-work.png'});
 await p.getByRole('button',{name:'Back to folders'}).click();ok(await p.getByRole('heading',{name:'Folders',exact:true}).isVisible(),'back goes to Folders');
 await N.getByRole('button',{name:'New note'}).click();await p.waitForTimeout(400);await p.locator('.ProseMirror h1').locator('visible=true').first().click({clickCount:3});await p.keyboard.type('From folders page');await p.waitForTimeout(500);await p.locator('header button').first().click();await p.waitForTimeout(300);
 await tab(p,'Notes');await p.waitForTimeout(300);ok(await vis('Work note')===1&&await vis('Loose note')===1&&await vis('From folders page')===1,'Notes shows every note');await p.screenshot({path:shots+'tab-notes.png'});
 await tab(p,'Folders');await p.getByRole('button',{name:/^Work/}).locator('visible=true').first().click();await p.waitForTimeout(300);ok(await vis('From folders page')===0,'+ on the Folders page adds to Notes');
 await tab(p,'Notes');for(const n of ['Checklists','Whiteboards']){await tab(p,n);await p.waitForTimeout(300);await p.screenshot({path:shots+'tab-'+n+'.png'})}
 await p.getByRole('button',{name:'Settings'}).locator('visible=true').click();await p.getByText(/^Dark/).locator('visible=true').first().click();await p.getByRole('button',{name:'Back'}).click();for(const n of ['Notes','Checklists']){await tab(p,n);await p.waitForTimeout(300);await p.screenshot({path:shots+'dark-'+n+'.png'})}});
await finish();

