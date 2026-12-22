// Run with Vite on http://127.0.0.1:5173 and Playwright installed.
// TEXO_PLAYWRIGHT_MODULE / TEXO_CHROMIUM_PATH can use a preinstalled browser runtime.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.TEXO_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.TEXO_CHROMIUM_PATH || undefined });

const FORMULA = 'F = \\frac{GMm}{r^2}';
const existing = '<div data-type="math-block" data-latex="a+b"></div><p></p>';
const h1 = 'heading:Title';
const before = 'paragraph:Before';
const empty = 'paragraph:';
const math = (latex) => `mathBlock:${latex}`;

async function openNewBox({ page, box }) {
  await page.keyboard.press('Enter');
  await page.keyboard.type('$$ ');
  await focused(box);
}

async function openExisting({ page, box, press }) {
  await press(page.locator('.katex-math-block:visible'));
  await focused(box);
}

// [name, note body, what to do, expected blocks]
const cases = [
  ['$$...$$ typed on its own line', '<p>Before</p>', async ({ page }) => {
    await page.keyboard.press('Enter');
    await page.keyboard.type('$$' + FORMULA + '$$');
    await page.keyboard.type('after');
  }, [h1, before, math(FORMULA), 'paragraph:after']],

  ['\\[...\\] typed on its own line', '<p>Before</p>', async ({ page }) => {
    await page.keyboard.press('Enter');
    await page.keyboard.type('\\[' + FORMULA + '\\]');
  }, [h1, before, math(FORMULA), empty]],

  ['$$...$$ typed as the title keeps the formula', '<p>Before</p>', async ({ page, press }) => {
    await press(page.locator('.tiptap:visible h1'));
    await page.keyboard.press('End');
    for (const _ of 'Title') await page.keyboard.press('Backspace');
    await page.keyboard.type('$$a+b$$');
  }, ['heading:', math('a+b'), before]],

  ['$$...$$ typed in a list item stays in the list', '<ul><li><p>Before</p></li></ul>', async ({ page }) => {
    await page.keyboard.press('Enter');
    await page.keyboard.type('$$a+b$$');
  }, [h1, 'bulletList:[listItem:[paragraph:Before],listItem:[paragraph:,mathBlock:a+b]]']],

  ['new box: type and press Enter', '<p>Before</p>', async (t) => {
    await openNewBox(t);
    await t.page.keyboard.type(FORMULA);
    await t.page.keyboard.press('Enter');
  }, [h1, before, math(FORMULA), empty]],

  ['new box: press the field first', '<p>Before</p>', async (t) => {
    await openNewBox(t);
    await t.press(t.box);
    await t.page.waitForTimeout(150);
    await t.page.keyboard.type(FORMULA);
    await t.page.keyboard.press('Enter');
  }, [h1, before, math(FORMULA), empty]],

  ['new box: press its padding first', '<p>Before</p>', async (t) => {
    await openNewBox(t);
    await t.press(t.page.locator('.katex-math-block:visible'), { position: { x: 5, y: 5 } });
    await t.page.waitForTimeout(150);
    await t.page.keyboard.type(FORMULA);
    await t.page.keyboard.press('Enter');
  }, [h1, before, math(FORMULA), empty]],

  ['existing formula: press the field and edit', '<p>Before</p>' + existing, async (t) => {
    await openExisting(t);
    await t.press(t.box);
    await t.page.keyboard.press('End');
    await t.page.keyboard.press('Backspace');
    await t.page.keyboard.type('c');
    await t.press(t.page.getByRole('button', { name: 'Done', exact: true }));
  }, [h1, before, math('a+c'), empty]],

  ['existing formula: pressing elsewhere saves it', '<p>Before</p>' + existing, async (t) => {
    await openExisting(t);
    await t.page.keyboard.type('x+y');
    await t.press(t.page.locator('.tiptap:visible p', { hasText: 'Before' }));
  }, [h1, before, math('x+y'), empty]],

  ['existing formula: Delete button', '<p>Before</p>' + existing, async (t) => {
    await openExisting(t);
    await t.press(t.page.locator('.katex-math-block:visible button', { hasText: 'Delete' }));
  }, [h1, before, empty]],
];

async function focused(box) {
  await box.waitFor();
  await box.evaluate(async (el) => {
    for (let i = 0; i < 50 && document.activeElement !== el; i++) await new Promise((r) => setTimeout(r, 20));
    if (document.activeElement !== el) throw new Error('The formula field never got focus');
  });
}

async function run([name, body, act, expected], mobile) {
  const label = `${mobile ? 'mobile ' : 'desktop'} ${name}`;
  const context = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }
    : { viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  try {
    await page.route('**/*', (route) => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
    await page.addInitScript((note) => localStorage.setItem('apple_notes_data_v1', JSON.stringify([note])), {
      id: 'math-test-note', title: 'Title', content: '<h1>Title</h1>' + body, plainTextPreview: 'Before',
      folderId: 'default', isPinned: false, createdAt: 1, updatedAt: 1,
    });
    await page.goto('http://127.0.0.1:5173', { timeout: 20000 });
    await page.getByText('Title', { exact: true }).and(page.locator(':visible')).first().click({ timeout: 20000 });
    const press = (target, options) => mobile ? target.tap(options) : target.click(options);
    await press(page.locator('.tiptap:visible p', { hasText: 'Before' }));
    await page.waitForTimeout(200); // the note takes focus after the press
    await page.keyboard.press('End');
    await act({ page, press, box: page.locator('.katex-math-block input:visible') });
    await page.waitForTimeout(150);
    const blocks = await page.evaluate(() => {
      const show = (node) => node.type.name === 'mathBlock' ? `mathBlock:${node.attrs.latex}`
        : node.isTextblock ? `${node.type.name}:${node.textContent}`
        : `${node.type.name}:[${node.content.content.map(show).join(',')}]`;
      const el = [...document.querySelectorAll('.tiptap')].find((e) => e.offsetParent);
      return el.editor.state.doc.content.content.map(show);
    });
    assert.deepEqual(blocks, expected);
    assert.deepEqual(errors, []);
    return `ok    ${label}`;
  } catch (error) {
    process.exitCode = 1;
    const detail = error.code === 'ERR_ASSERTION' ? `got ${JSON.stringify(error.actual)}` : error.message.split('\n')[0];
    return `FAIL  ${label}\n        ${detail}${errors.length ? `\n        page error: ${errors[0]}` : ''}`;
  } finally {
    await context.close();
  }
}

try {
  const jobs = cases.flatMap((c) => [[c, false], [c, true]]);
  const results = [];
  // A few pages at a time
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (jobs.length) results.push(await run(...jobs.shift()));
  }));
  console.log(results.sort().join('\n'));
} finally {
  await browser.close();
}
