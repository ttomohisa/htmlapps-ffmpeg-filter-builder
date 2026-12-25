'use strict';
// Bounded native layout regression. Inputs are synthetic, with no personal data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const cfg = {"slug": "ffmpeg-filter-builder", "bp": 700, "nav": "#mobileActionBar", "header": "#helpDialog .dialog-header", "body": "#helpDialog > .dialog-body", "details": "#helpDialog .help-build details", "ids": ["buildVersion", "builderVersion", "builtAt"], "end": "#builtAt", "hideBuild": false};
const evidence = path.resolve('test-results/mobile-layout');
async function settle(page) { await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))); }
async function bounds(locator, width, height, label, vertical = true) {
  const r = await locator.boundingBox();
  assert.ok(r && r.x >= -1 && r.x + r.width <= width + 1 && (!vertical || (r.y >= -1 && r.y + r.height <= height + 1)), label + ': bounds ' + JSON.stringify(r));
}
async function assertPreviewFits(page, width, label) {
  // Wait for the viewport and its CSS media queries to settle after resize.
  await page.waitForFunction(expected => innerWidth === expected, width, {timeout:10000});
  const layout = await page.evaluate(() => {
    const panel = document.querySelector('.preview-panel').getBoundingClientRect();
    const selectors = [
      '.preview-grid', '.preview-grid > div:first-child', '.preview-grid > div:last-child',
      '.preview-shell', '.preview-controls', '.preview-start-control', '.preview-duration-row',
      '.metric-grid', '.command-tabs', '.command-card', '.command-head', '.command-code', '.compiler-meta'
    ];
    const elements = selectors.map(selector => {
      const element = document.querySelector(selector), rect = element.getBoundingClientRect();
      return {selector, left:rect.left, right:rect.right, clientWidth:element.clientWidth, scrollWidth:element.scrollWidth};
    });
    const title = document.querySelector('#heroTitle').getBoundingClientRect();
    return {panel:{left:panel.left,right:panel.right}, titleHeight:title.height,
      mobileMatch:matchMedia('(max-width:700px)').matches,
      titleFontSize:getComputedStyle(document.querySelector('#heroTitle')).fontSize, elements};
  });
  for (const item of layout.elements) {
    assert.ok(item.left >= layout.panel.left - 1 && item.right <= layout.panel.right + 1, label + ': clipped Preview section: ' + JSON.stringify(item));
    if (item.selector !== '.command-code') {
      assert.ok(item.scrollWidth <= item.clientWidth + 3, label + ': intrinsic content overflow: ' + JSON.stringify(item));
    }
  }
  if (width <= 393) assert.equal(layout.mobileMatch,true,label + ': phone viewport must activate phone CSS');
  if (layout.mobileMatch) {
    assert.equal(layout.titleFontSize, '20px', label + ': Japanese and English hero headings use the same phone font size');
    assert.ok(layout.titleHeight <= 30, label + ': short hero title should fit on one phone line');
  }
}
async function metadata(page, rendered) {
  for (const id of cfg.ids) {
    assert.equal(await page.locator('#' + id).count(), 1, id + ' unique');
    assert.equal(await page.locator('#helpDialog #' + id).count(), 1, id + ' inside Help');
    assert.equal(await page.locator('main #' + id).count(), 0, id + ' removed from main');
  }
  assert.match(await page.locator('#buildVersion').textContent(), /^\d+\.\d+\.\d+$/);
  assert.match(await page.locator('#builtAt').textContent(), /^\d{4}-\d\d-\d\d \d\d:\d\d UTC$/);
  if (cfg.slug === 'ffmpeg-filter-builder') {
    assert.equal(await page.locator('#builderVersion').textContent(), rendered ? 'v1.10.2' : '—', 'preserve lazy runtime population');
    for (const id of ['threadMode', 'isolationValue', 'filterCount', 'encoderList', 'workerCount']) {
      assert.equal(await page.locator('#' + id).count(), 1);
      assert.equal(await page.locator('main #' + id).count(), 0, id + ' removed from main');
      assert.equal(await page.locator('#helpDialog #' + id).count(), 1, id + ' preserved in Help');
    }
    for (const id of ['licenseDetails','textFontLicense','runtimeDetailsSection']) {
      assert.equal(await page.locator('#helpDialog #' + id).count(), 1, id + ' in Help');
      assert.equal(await page.locator('main #' + id).count(), 0, id + ' absent from main');
    }
    assert.ok((await page.locator('#textFontLicense').textContent()).length > 500, 'Full font license text remains embedded');
    assert.equal(await page.locator('#isolationValue').textContent(), 'false', 'file mode remains non-isolated');
    if (rendered) {
      assert.equal(await page.locator('#threadMode').textContent(), 'single-thread');
      assert.match(await page.locator('#filterCount').textContent(), /^[1-9]\d*$/);
      assert.match(await page.locator('#encoderList').textContent(), /libx264/);
      assert.equal(await page.locator('#workerCount').textContent(), '0');
    }
  } else assert.match(await page.locator('#dependencyCount').textContent(), /^\d+$/);
}
async function main() {
  fs.mkdirSync(evidence, { recursive: true });
  const browser = await chromium.launch();
  try {
    const cases = [];
    for (const language of ['ja', 'en']) for (const [width, height] of [[1360,900], [cfg.bp+1,568], [cfg.bp,568], [320,568], [393,252]]) cases.push({ file:'dist/index.html', language, width, height });
    cases.push({file:'dist/index.self-extract.html',language:'en',width:360,height:640}, {file:cfg.slug+'.html',language:'ja',width:1360,height:900});
    if (cfg.slug === 'ffmpeg-filter-builder') cases.push({file:'dist/index.mt.html',language:'en',width:320,height:568}, {file:cfg.slug+'.mt.html',language:'ja',width:1360,height:900});
    for (const {file, language, width, height} of cases) {
      const context = await browser.newContext({ viewport:{width,height}, locale:language, reducedMotion:'reduce' });
      const page = await context.newPage(), errors = [], requests = [], label = `${file} ${language} ${width}x${height}`;
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('request', r => { if (/^https?:/.test(r.url())) requests.push(r.url()); });
      let rendered = false;
      try {
        await page.goto(pathToFileURL(path.resolve(file)).href);
        await page.locator('#helpButton').waitFor();
        await page.waitForFunction(() => /^\d+\.\d+\.\d+$/.test(document.querySelector('#buildVersion').textContent));
        if (await page.locator('html').getAttribute('lang') !== language) await page.locator('#languageButton').click();
        assert.equal((await page.locator('[data-i18n="localBadge"]').textContent()).trim(), language === 'ja' ? '完全ローカル処理' : 'Fully local processing');
        assert.equal(await page.locator('.local-badge').isVisible(), page.viewportSize().width > 820 && (width > cfg.bp), label + ': local processing badge hides only on phones');
        if (await page.locator('.local-badge').isVisible()) await bounds(page.locator('.local-badge'), width, height, label, false);
        assert.equal(await page.locator('body > footer').isVisible(), page.viewportSize().width > 820, label + ': initial footer');
        await assertPreviewFits(page, width, label + ' initial');
        // 1722-byte, one-second 96x64 green H.264 MP4 with no audio, generated by FFmpeg.
        const mt=file.includes('.mt.');
        if (!mt) {
          await page.locator('#fileInput').setInputFiles({name:'synthetic-green.mp4',mimeType:'video/mp4',buffer:Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAN1bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAqB0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAGAAAABAAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAQAAABAAAAAAIYbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAKABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABw21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAYNzdGJsAAAAv3N0c2QAAAAAAAAAAQAAAK9hdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAGAAQABIAAAASAAAAAAAAAABFUxhdmM2MS4xOS4xMDEgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAANWF2Y0MBZAAK/+EAGGdkAAqs2UYmwEQAAAMABAAAAwAoPEiWWAEABmjr48siwP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAYqAAAAAAAAAAYc3R0cwAAAAAAAAABAAAABQAACAAAAAAUc3RzcwAAAAAAAAABAAAAAQAAADhjdHRzAAAAAAAAAAUAAAABAAAQAAAAAAEAACgAAAAAAQAAEAAAAAABAAAAAAAAAAEAAAgAAAAAHHN0c2MAAAAAAAAAAQAAAAEAAAAFAAAAAQAAAChzdHN6AAAAAAAAAAAAAAAFAAAC4QAAAA8AAAANAAAADAAAAAwAAAAUc3RjbwAAAAAAAAABAAADpQAAAGF1ZHRhAAAAWW1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALGlsc3QAAAAkqXRvbwAAABxkYXRhAAAAAQAAAABMYXZmNjEuNy4xMDMAAAAIZnJlZQAAAx1tZGF0AAACrQYF//+p3EXpvebZSLeWLNgg2SPu73gyNjQgLSBjb3JlIDE2NCByMzEwOCAzMWUxOWY5IC0gSC4yNjQvTVBFRy00IEFWQyBjb2RlYyAtIENvcHlsZWZ0IDIwMDMtMjAyMyAtIGh0dHA6Ly93d3cudmlkZW9sYW4ub3JnL3gyNjQuaHRtbCAtIG9wdGlvbnM6IGNhYmFjPTEgcmVmPTMgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDExMyBtZT1oZXggc3VibWU9NyBwc3k9MSBwc3lfcmQ9MS4wMDowLjAwIG1peGVkX3JlZj0xIG1lX3JhbmdlPTE2IGNocm9tYV9tZT0xIHRyZWxsaXM9MSA4eDhkY3Q9MSBjcW09MCBkZWFkem9uZT0yMSwxMSBmYXN0X3Bza2lwPTEgY2hyb21hX3FwX29mZnNldD0tMiB0aHJlYWRzPTIgbG9va2FoZWFkX3RocmVhZHM9MSBzbGljZWRfdGhyZWFkcz0wIG5yPTAgZGVjaW1hdGU9MSBpbnRlcmxhY2VkPTAgYmx1cmF5X2NvbXBhdD0wIGNvbnN0cmFpbmVkX2ludHJhPTAgYmZyYW1lcz0zIGJfcHlyYW1pZD0yIGJfYWRhcHQ9MSBiX2JpYXM9MCBkaXJlY3Q9MSB3ZWlnaHRiPTEgb3Blbl9nb3A9MCB3ZWlnaHRwPTIga2V5aW50PTI1MCBrZXlpbnRfbWluPTUgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD00MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTIzLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAAAsZYiEABL//ujJ/MsrL+PUNjcGBDJ2nHMI9HTDq9PBYc3/Xg7N4DYZmPl7dMkAAAALQZokbEP//qmWWkAAAAAJQZ5CeIIfAOSBAAAACAGeYXRD/wGtAAAACAGeY2pD/wGt','base64')});
          await page.waitForFunction(()=>!document.querySelector('#previewButton').disabled);
          // A decoded frame appears in the Graph Input node and its Inspector.
          await page.waitForFunction(() => {
            const graph = document.querySelector('#nodeLayer .node-video-thumbnail img');
            const inspector = document.querySelector('#inspectorBody .file-thumb.video-thumbnail img');
            return graph?.getAttribute('src')?.startsWith('data:image/jpeg;base64,') &&
              inspector?.getAttribute('src') === graph.getAttribute('src');
          }, null, {timeout:15000});
          const thumbnailMetrics=await page.evaluate(() => {
            const graph=document.querySelector('#nodeLayer .node-video-thumbnail img');
            const inspector=document.querySelector('#inspectorBody .file-thumb.video-thumbnail img');
            return {graph:graph.naturalWidth,inspector:inspector.naturalWidth,
              size:graph.getAttribute('src').length};
          });
          assert.ok(thumbnailMetrics.graph>0 && thumbnailMetrics.inspector>0 && thumbnailMetrics.size>200, label+': decoded video thumbnails must be visible in both UI surfaces');
          if (file==='dist/index.html' && language==='en' && width===1360) {
            await page.locator('#previewButton').click();
            await page.waitForFunction(()=>{const v=document.querySelector('#previewVideo');return v.readyState>=2&&v.videoWidth>0&&document.querySelector('#builderVersion').textContent==='v1.10.2';},{},{timeout:90000});
            rendered=true;
          }
        } else {
          assert.equal(await page.evaluate(()=>crossOriginIsolated),false);
          assert.equal(await page.locator('#previewButton').isDisabled(),true,'MT execution remains blocked on file URLs');
        }
        for (const w of [cfg.bp+1, cfg.bp, width]) {
          await page.setViewportSize({width:w,height}); await settle(page);
          await assertPreviewFits(page, w, label + ' resized ' + w);
          assert.equal(await page.locator('body > footer').isVisible(), page.viewportSize().width > 820, label + ': footer resize');
           assert.equal(await page.locator('.local-badge').isVisible(), page.viewportSize().width > 820 && (w > cfg.bp), label + ': local badge resize');
          assert.equal(await page.locator(cfg.nav).isVisible(), w <= cfg.bp, label + ': functional bar');
          if (w <= cfg.bp) await bounds(page.locator(cfg.nav), w, height, label);
        }
        await page.evaluate(() => scrollTo({left:0,top:0,behavior:'instant'})); await settle(page);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), label + ': page width');
        if (width > cfg.bp) {
          await page.waitForFunction(() => document.querySelectorAll('#minimapEdges path').length > 0);
          const map = await page.locator('#graphMinimapSvg').boundingBox();
          const caption = await page.locator('.minimap-label').boundingBox();
          assert.ok(map.y >= caption.y + caption.height - 1, label + ': Overview caption must not overlay the map');
        }
        if (file==='dist/index.html' && width===1360) await page.screenshot({path:path.join(evidence,`${language}-graph-overview.png`)});
        if (file==='dist/index.html' && width===320) {
          await page.locator('.preview-panel').screenshot({path:path.join(evidence,`${language}-preview-320.png`)});
          await page.locator('#requestTab').click();
          await assertPreviewFits(page, width, label + ' request tab');
          await page.locator('#commandTab').click();
          await assertPreviewFits(page, width, label + ' command tab');
        }
        await page.locator('#helpButton').click();
        const body = page.locator(cfg.body), details = page.locator('[data-bk-about]');
        await metadata(page, rendered);
        await page.locator('#runtimeDetailsSection summary').click();
        assert.equal(await page.locator('#runtimeDetailsSection').evaluate(e => e.open), true, label + ': runtime diagnostic disclosure opens');
        await page.locator('#licenseDetails summary').click();
        assert.equal(await page.locator('#licenseDetails').evaluate(e => e.open), true, label + ': license disclosure opens');
        assert.equal(await page.locator('#textFontLicense').isVisible(), true, label + ': embedded license text visible in Help');
        assert.ok(await page.locator('#licenseDetails').evaluate(e => e.scrollWidth <= e.clientWidth+1), label + ': license disclosure does not overflow horizontally');
        assert.ok(await body.evaluate(e => e.lastElementChild.matches('[data-bk-about]')), label + ': final Help child');
        const hiddenBuild = false;
        assert.equal(await details.isVisible(), !hiddenBuild, label + ': preserve metadata visibility');
        if (!hiddenBuild) {
          assert.equal(await details.evaluate(e => e.open), false);
          const summary = details.locator(':scope > summary');
          await summary.scrollIntoViewIfNeeded(); await summary.focus(); await page.keyboard.press('Enter');
          assert.equal(await details.evaluate(e => e.open), true);
          assert.equal(await page.locator('#helpDialog').isVisible(), true, label + ': keyboard disclosure stays inside Help');
        }
        await body.evaluate(e => { e.scrollTop = e.scrollHeight; }); await settle(page);
        const end = page.locator('[data-bk-about] [data-bk-copy] [data-bk-'+language+']');
        await end.scrollIntoViewIfNeeded();
        const last = await end.evaluate(el => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let node, last;
          while (node = walker.nextNode()) if (node.textContent.trim()) last = node;
          if (!last) throw Error('No final Help text');
          const range = document.createRange(); range.setStart(last,last.textContent.trimEnd().length-1); range.setEnd(last,last.textContent.trimEnd().length);
          const r = range.getBoundingClientRect(); let top = 0, bottom = innerHeight;
          for (let p = el.parentElement; p; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowY)) {
            const b = p.getBoundingClientRect(); top = Math.max(top,b.top); bottom = Math.min(bottom,b.bottom);
          }
          return {top:r.top,bottom:r.bottom,clipTop:top,clipBottom:bottom};
        });
        assert.ok(last.top >= last.clipTop-1 && last.bottom <= last.clipBottom+1, label + ': Help end ' + JSON.stringify(last));
        assert.ok(await body.evaluate(e => e.scrollWidth <= e.clientWidth+1), label + ': Help width');
        await bounds(page.locator(cfg.header), width, height, label);
        const chrome = await page.locator(cfg.header).evaluate(header => {
          const rect = e => { const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,width:r.width,height:r.height}; };
          return {header:rect(header),dialog:rect(header.closest('dialog')),title:rect(header.querySelector('h2')),close:rect(header.querySelector('button'))};
        });
        for (const key of ['title','close']) {
          const r=chrome[key], h=chrome.header, d=chrome.dialog;
          assert.ok(r.x>=Math.max(h.x,d.x)-1 && r.x+r.width<=Math.min(h.x+h.width,d.x+d.width)+1 && r.y>=Math.max(h.y,d.y)-1 && r.y+r.height<=Math.min(h.y+h.height,d.y+d.height)+1, label+': Help '+key+' containment '+JSON.stringify(chrome));
        }
        if (file==='dist/index.html' && [1360,320].includes(width)) { await settle(page); await page.screenshot({path:path.join(evidence,`${language}-${width}.png`)}); }
        const box=await page.locator('#helpDialog').boundingBox();
        const point=[[1,1],[width-1,1],[1,height-1],[width-1,height-1]].find(([x,y])=>x<box.x||x>box.x+box.width||y<box.y||y>box.y+box.height);
        assert.ok(point,label+': genuine backdrop');
        const before=await page.evaluate(()=>({root:scrollY,main:document.querySelector('main').scrollTop}));
        await page.mouse.move(...point); await page.mouse.wheel(0,400); await page.waitForTimeout(100);
        assert.deepEqual(await page.evaluate(()=>({root:scrollY,main:document.querySelector('main').scrollTop})),before,label+': background locked');
        await page.keyboard.press('Escape'); assert.equal(await page.locator('#helpDialog').isVisible(),false);
        await page.locator('#languageButton').click(); await page.locator('#languageButton').click(); await metadata(page,rendered);
        await page.locator('#helpButton').click(); await page.locator('#closeHelpButton').click(); assert.equal(await page.locator('#helpDialog').isVisible(),false);
        assert.deepEqual(errors,[],label+': console errors'); assert.deepEqual(requests,[],label+': runtime requests');
        console.log('PASS '+label);
      } catch (e) { await page.screenshot({path:path.join(evidence,'failure.png')}).catch(()=>{}); throw new Error(label+': '+e.message,{cause:e}); }
      finally { await context.close(); }
    }
  } finally { await browser.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
