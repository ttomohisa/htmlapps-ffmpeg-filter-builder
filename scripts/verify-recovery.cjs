// Run after the standalone build with Playwright installed.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const key = 'ffmpeg-filter-builder-project-v1';
const file = path.resolve(__dirname, '../dist/index.html');
const saved = page => page.evaluate(key => localStorage.getItem(key), key);
const types = project => project.graph.nodes.map(node => node.type);

async function add(page, type) {
  await page.fill('#paletteSearchInput', type);
  await page.click(`[data-add-node="${type}"]`);
}
async function waitForSave(page, count) {
  await page.waitForFunction(([key, count]) =>
    JSON.parse(localStorage.getItem(key))?.graph.nodes.length === count, [key, count]);
  return saved(page);
}
async function downloadGraph(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.click('#draftWarning #saveDraftGraph')
  ]);
  assert.match(download.suggestedFilename(), /-graph\.json$/);
  return JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
}

async function check(browser, url) {
  const context = await browser.newContext({locale:'ja-JP', viewport:{width:1360,height:900}});
  context.setDefaultTimeout(10000);
  const errors = [];
  async function open() {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(url);
    await page.locator('#nodeLayer .node-card').first().waitFor();
    return page;
  }
  try {
    const a = await open(), idle = await open();
    assert.equal(await saved(a), null);
    await add(a, 'trim');
    const first = await waitForSave(a, 4);
    assert.equal(await idle.isVisible('#draftWarning'), false);
    await idle.close();
    const b = await open();
    assert.ok(await b.isVisible('#recoveryBanner'));
    for (const selector of ['.editor-grid', '#mobileActionBar', '.preview-panel', '.full-render-panel']) {
      assert.ok(await b.locator(selector).evaluate(el => el.inert), selector);
    }
    // Trim is inside a closed group. Try the same visible control a user
    // would have to activate before reaching it, using a real pointer.
    const filters = b.locator('summary[data-i18n="videoFilters"]');
    await filters.click({force:true});
    await filters.evaluate(el => el.focus());
    assert.equal(await filters.evaluate(el => el.parentElement.open || el === document.activeElement), false);
    await b.keyboard.press('Delete');
    await b.keyboard.press('Control+z');
    await b.locator('#graphScroll').dispatchEvent('drop', {
      dataTransfer:await b.evaluateHandle(() => {
        const data = new DataTransfer();
        data.items.add(new File(['test'], 'test.png', {type:'image/png'}));
        return data;
      })
    });
    await b.click('#languageButton');
    assert.equal(await b.textContent('#discardRecoveryButton'), 'Start new');
    await b.click('#helpButton');
    await b.keyboard.press('Escape');
    await b.locator('#helpDialog').waitFor({state:'hidden'});
    assert.equal(await b.locator('.node-card').count(), 3);
    assert.equal(await saved(b), first);
    await b.click('#languageButton');
    await b.click('#discardRecoveryButton');
    assert.equal(await b.locator('.node-card').count(), 3);
    assert.equal(await saved(b), first);
    await b.click('#zoomInButton');
    const area = await b.locator('#graphScroll').boundingBox();
    await b.mouse.move(area.x + 80, area.y + 60);
    await b.mouse.down();
    await b.mouse.move(area.x + 120, area.y + 100);
    await b.mouse.up();
    await b.waitForTimeout(300); // Longer than the 120 ms autosave debounce.
    await b.close();
    assert.equal(await saved(a), first, 'start new, view changes and close must keep the previous save');

    const stale = await open(), waiting = await open();
    await stale.click('#restoreRecoveryButton');
    await add(a, 'trim');
    const latest = await waitForSave(a, 5);
    await waiting.click('#restoreRecoveryButton');
    assert.equal(await waiting.locator('.node-card[aria-label="Trim"]').count(), 2);
    await waiting.close();
    await add(stale, 'blur');
    await stale.locator('#draftWarning').waitFor();
    assert.equal(await stale.isVisible('#retryDraft'), false);
    assert.match(await stale.textContent('#draftWarning'), /別のタブ/);
    const exported = await downloadGraph(stale);
    assert.deepEqual(types(exported), ['input','scale','output','trim','blur']);
    assert.equal(exported.graph.schemaVersion, 4);
    await stale.close();
    assert.equal(await saved(a), latest, 'a stale tab cannot overwrite a newer autosave');

    const fresh = await open();
    await fresh.click('#discardRecoveryButton');
    await add(fresh, 'blur');
    const replacement = await waitForSave(fresh, 4);
    assert.deepEqual(types(JSON.parse(replacement)), ['input','scale','output','blur']);
    // The previous writer has no timer left. A storage notification can still
    // arrive after its save, so the replaced graph must remain recoverable.
    await a.locator('#draftWarning').waitFor();
    assert.deepEqual(types(await downloadGraph(a)), types(JSON.parse(latest)));
    assert.equal(await saved(a), replacement);
    await fresh.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await fresh.reload();
    await fresh.waitForFunction(() => {
      const button = document.querySelector('#restoreRecoveryButton').getBoundingClientRect();
      return button.top >= document.querySelector('.app-header').getBoundingClientRect().bottom && button.bottom <= innerHeight;
    });
    await fresh.click('#restoreRecoveryButton');
    await fresh.evaluate(key => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k, v) {
        if (k === key) throw new DOMException('Storage full','QuotaExceededError');
        return original.call(this, k, v);
      };
      window.allowSave = () => { Storage.prototype.setItem = original; };
    }, key);
    await add(fresh, 'trim');
    await fresh.locator('#draftWarning').waitFor();
    assert.ok(await fresh.isVisible('#retryDraft'));
    assert.equal(await saved(fresh), replacement);
    assert.deepEqual(types(await downloadGraph(fresh)), ['input','scale','output','blur','trim']);
    await fresh.evaluate(() => window.allowSave());
    await fresh.click('#retryDraft');
    await fresh.locator('#draftWarning').waitFor({state:'hidden'});
    await waitForSave(fresh, 5);
    // Reload before the debounce finishes. Only the pending edit should be flushed.
    await fresh.evaluate(() => {
      const field = document.querySelector('#outputFilenameInput');
      field.value = 'pending';
      field.dispatchEvent(new Event('input', {bubbles:true}));
    });
    await fresh.reload();
    await fresh.click('#restoreRecoveryButton');
    assert.equal(await fresh.inputValue('#outputFilenameInput'), 'pending.mp4');

    // No storage event is delivered to the writing document. Also keep the
    // timestamp intact to exercise the comparison on browsers without Web Locks.
    const sameTime = await fresh.evaluate(key => {
      Object.defineProperty(navigator, 'locks', {value:undefined});
      const project = JSON.parse(localStorage.getItem(key));
      project.outputFilename = 'newer.mp4';
      const raw = JSON.stringify(project);
      localStorage.setItem(key, raw);
      return raw;
    }, key);
    await fresh.fill('#outputFilenameInput', 'unsaved');
    await fresh.locator('#draftWarning').waitFor();
    assert.equal(await saved(fresh), sameTime);
    assert.equal((await downloadGraph(fresh)).outputFilename, 'unsaved.mp4');
    await fresh.close();

    // Queue two edits behind one lock so both tabs start with the same version.
    if (await a.evaluate(() => Boolean(navigator.locks))) {
      const left = await open(), right = await open();
      await Promise.all([left, right].map(tab => tab.click('#restoreRecoveryButton')));
      await a.evaluate(key => new Promise(ready => {
        navigator.locks.request(key, () => new Promise(release => {
          window.releaseLock = release;
          ready();
        }));
      }), key);
      await Promise.all([left.fill('#outputFilenameInput', 'left'), right.fill('#outputFilenameInput', 'right')]);
      await a.waitForFunction(async key => (await navigator.locks.query()).pending.filter(lock => lock.name === key).length === 2, key);
      await a.evaluate(() => window.releaseLock());
      await a.waitForFunction(key => ['left.mp4','right.mp4'].includes(JSON.parse(localStorage.getItem(key)).outputFilename), key);
      const winner = JSON.parse(await saved(a)).outputFilename;
      const [ok, conflict] = winner === 'left.mp4' ? [left, right] : [right, left];
      await conflict.locator('#draftWarning').waitFor();
      assert.equal(await ok.isVisible('#draftWarning'), false);
      assert.notEqual((await downloadGraph(conflict)).outputFilename, winner);
      assert.equal(JSON.parse(await saved(a)).outputFilename, winner);
    }
    assert.deepEqual(errors, []);
    console.log('PASS recovery, conflicts, JSON export, retry and pagehide', new URL(url).protocol);
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch();
  try {
    await check(browser, process.argv[2] || pathToFileURL(file).href);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
