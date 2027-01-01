import { srv, flags, O, ok, device, newNote, sees, run, shots, finish } from './harness.mjs';

await run('offline', async () => {
  const p = await device(true, { serviceWorkers: 'allow' });
  await p.goto(O);
  await p.waitForTimeout(700);
  await newNote(p, 'Written before the train');
  await p.waitForFunction(() => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then((r) => r.active?.state === 'activated'));
  // The rest is fetched five seconds after the start
  const kept = () => p.evaluate(async () => (await (await caches.open((await caches.keys()).find((n) => n.startsWith('texo-')))).keys()).length);
  const total = await p.evaluate(async () => (await (await fetch('/sw.js')).text()).match(/const (CORE|REST) = \[.*?\];/g).join('').match(/"\//g).length);
  for (let i = 0; i < 40 && (await kept()) < total; i++) await p.waitForTimeout(500);
  ok((await kept()) === total, `every file is kept (${await kept()} of ${total})`);

  flags.newerPage = '<!doctype html><title>newer</title>';
  await p.reload();
  ok((await p.title()) === 'newer', 'with a connection, the newest version opens, not the kept one');

  srv.closeAllConnections();
  await new Promise((r) => srv.close(r));
  ok(await fetch(O).then(() => false, () => true), 'the website is unreachable');
  await p.reload();
  ok(await sees(p, 'New Note'), 'texō opens without a connection, with the notes');
  await p.locator('nav').getByRole('button', { name: 'Whiteboards', exact: true }).click();
  await p.getByRole('button', { name: /new whiteboard|create a whiteboard/i }).locator('visible=true').first().click();
  await p.locator('.excalidraw canvas.interactive').first().waitFor({ timeout: 15000 });
  ok(true, 'whiteboards too');
  await p.goto(O + '/s/somecode').catch(() => {});
  ok((await p.title()) === 'texō Notes: Free Offline Notes App', 'and a shared link shows texō, not a browser error');
});

/** Stands in for the Mac app, where the owner is recognised (or not) as the test says. */
const asMac = (p, isOn) =>
  p.addInitScript((isOn) => {
    if (isOn && !localStorage.getItem('texo_app_lock')) localStorage.setItem('texo_app_lock', '1');
    window.owner = { isOwner: sessionStorage.getItem('isOwner') === '1', asked: [] };
    window.electronAPI = {
      platform: 'win32', isMac: false, onWindowHidden: () => () => {}, sendNewNote() {}, sendSearch() {}, sendCheckUpdates() {},
      checkForUpdates: async () => ({}), onUpdateProgress: () => () => {},
      appLock: {
        isAvailable: async () => window.owner.isAvailable !== false,
        confirm: async (reason) => (window.owner.asked.push(reason), window.owner.isOwner),
      },
    };
  }, isOn);
const setOwner = (p, isOwner) => p.evaluate((is) => { window.owner.isOwner = is; sessionStorage.setItem('isOwner', is ? '1' : '0'); }, isOwner);
const locked = (p) => p.getByRole('heading', { name: 'texō is locked' });
const goAway = async (p, ms) => {
  await p.evaluate((ms) => {
    const set = (hidden) => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
    const now = Date.now;
    set(true);
    Date.now = () => now() + ms;
    set(false);
  }, ms);
  await p.waitForTimeout(300);
};

await run('app-lock', async () => {
  const p = await device();
  await asMac(p, false);
  await p.goto(O);
  await p.waitForTimeout(700);
  await newNote(p, 'Behind the lock');
  await p.getByRole('button', { name: /^Settings/ }).locator('visible=true').first().click();
  const toggle = p.getByRole('switch', { name: /App lock/ });
  await toggle.click();
  ok((await toggle.getAttribute('aria-checked')) === 'false', "someone else can't turn it on");
  await setOwner(p, true);
  await toggle.click();
  await p.waitForTimeout(200);
  ok((await toggle.getAttribute('aria-checked')) === 'true', 'the owner can');
  await p.screenshot({ path: shots + 'app-lock-setting.png' });
  await setOwner(p, false);
  await p.reload();
  await locked(p).waitFor();
  await p.screenshot({ path: shots + 'app-locked.png' });
  ok(!(await p.content()).includes('Behind the lock'), 'locked when it opens, with no note on the page');
  ok((await p.evaluate(() => window.owner.asked.length)) === 1, 'asks by itself, once');
  await p.getByRole('button', { name: 'Unlock' }).click();
  await p.waitForTimeout(300);
  ok(await locked(p).isVisible(), 'stays locked for someone else');
  await setOwner(p, true);
  await p.getByRole('button', { name: 'Unlock' }).click();
  ok(await sees(p, 'Behind the lock'), 'opens for the owner');
  await setOwner(p, false);
  await goAway(p, 30_000);
  ok(!(await locked(p).isVisible()), 'a short time away is fine');
  await goAway(p, 61_000);
  ok(await locked(p).isVisible(), 'a minute away locks it');
  await p.evaluate(() => (window.owner.isAvailable = false));
  await p.getByRole('button', { name: 'Unlock' }).click();
  await p.waitForTimeout(300);
  ok(!(await locked(p).isVisible()), "a device without a screen lock can't lock its owner out");
});

await run('no-app-lock-on-the-website', async () => {
  const p = await device();
  await p.addInitScript(() => localStorage.setItem('texo_app_lock', '1'));
  await p.goto(O);
  await p.waitForTimeout(700);
  ok(!(await locked(p).isVisible()), 'never locked');
  await p.getByRole('button', { name: /^Settings/ }).locator('visible=true').first().click();
  await p.waitForTimeout(400);
  ok((await p.getByRole('switch', { name: /App lock/ }).count()) === 0, 'and not offered');
});

await finish();
