const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync('src/index.template.html', 'utf8');
const helpStart = html.lastIndexOf('<dialog', html.indexOf('id="helpDialog"'));
const help = html.slice(helpStart, html.indexOf('</dialog>', helpStart));
test('only the informational page footer hides at the existing phone breakpoint', () => {
  assert.ok(html.includes('@media (max-width: 700px) { body > footer { display: none; } .local-badge { display: none; } }'));
  assert.match(html, /\.palette-panel \.palette-group \{ margin:0 0 10px; \}/, 'Palette spacing must work even with the hidden input picker between disclosures');
});
test('the footer and end of Help share the build version and the app license', () => {
  const appRoot = require('node:path').resolve(__dirname, '..');
  const readApp = file => fs.readFileSync(require('node:path').join(appRoot, file), 'utf8');
  const version = JSON.parse(readApp('app.config.json').replace(/^\uFEFF/, '')).version;
  const license = JSON.parse(readApp('src/app-info.json').replace(/^\uFEFF/, '')).license;
  const source = html;
  const footer = source.match(/<footer\b[^>]*data-bk-footer[\s\S]*?<\/footer>/)[0];
  const help = source.match(/<dialog\b[^>]*data-bk-panel="help"[\s\S]*?<\/dialog>/)[0];
  const compiled = !source.includes('<!--BK:VERSION-->');
  const expected = compiled ? version : '<!--BK:VERSION-->';
  assert.equal((source.match(/<details [^>]*data-bk-about\b/g) || []).length, 1);
  assert.doesNotMatch(source, /id="(?:versionBadge|helpVersion)"/);
  assert.match(source, /@media\(max-width:820px\)\{\[data-bk-footer\]\{display:none!important\}\}/);
  assert.ok(footer.includes('v' + expected));
  assert.ok(footer.includes(compiled ? license : '<!--BK:LICENSE-->'));
  assert.ok(help.includes('data-version="' + expected + '"'));
  assert.ok(help.includes('>' + expected + '</dd>'));
  assert.equal((help.match(/data-built="/g) || []).length, 1);
  assert.match(help, /data-bk-license\b[\s\S]*data-bk-copy\b/);
  assert.match(help, /<\/details>\s*(?:<!--[^>]*-->\s*)?(?:<\/div>\s*)*(?:<!--[^>]*-->\s*)?<\/dialog>$/);
});

test('keyboard activation inside Help cannot trigger backdrop dismissal', () => {
  assert.match(html, /helpDialog\.addEventListener\('click',\s*event\s*=>\s*\{\s*if\s*\(event\.target\s*!==\s*helpDialog\)\s*return;/);
});
test('the existing Japanese and English privacy badge remains canonical', () => {
  assert.match(html, /localBadge:\s*'完全ローカル処理'/);
  assert.match(html, /localBadge:\s*'Fully local processing'/);
});
test('Preview and Compiler grid shrink at narrow widths without hiding contents', () => {
  assert.match(html, /\.preview-grid \{ grid-template-columns:minmax\(0,1fr\); \}/, 'Use a zero-minimum grid track for stacked panels');
  assert.match(html, /\.preview-grid > \* \{ min-width:0; max-width:100%; \}/, 'Allow both Preview and Compiler columns to shrink');
  assert.match(html, /\.preview-duration-row \{ display:grid; grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(html, /\.command-head \{ flex-wrap:wrap; \}/, 'Compiler title and shell controls must wrap on phones');
  assert.match(html, /\.page-intro h2 \{ font-size:20px; line-height:1\.35; \}/, 'Both hero title locales must use the same phone font size');
  assert.ok(html.includes("introTitle:'動画フィルターを組み立てる'"));
  assert.ok(html.includes("introTitle:'Build video filters'"));
  assert.ok(html.includes("previewTitle:'プレビューとコマンド'"));
});
test('runtime diagnostics and complete font license move into Help without losing their IDs', () => {
  const main = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
  for (const id of ['threadMode', 'isolationValue', 'filterCount', 'encoderList', 'workerCount']) {
    assert.equal(html.split('id="' + id + '"').length - 1, 1);
    assert.ok(!main.includes('id="' + id + '"'), id + ' absent from main');
    assert.ok(help.includes('id="' + id + '"'), id + ' retained in Help');
  }
  assert.ok(html.includes("runtimeDetails:'Runtime情報'"));
  assert.ok(html.includes("runtimeDetails:'Runtime information'"));
  assert.equal(html.split('id="licenseDetails"').length - 1, 1, 'License disclosure remains unique');
  assert.equal(html.split('id="textFontLicense"').length - 1, 1, 'Full embedded font license ID remains unique');
  assert.ok(help.includes('id="licenseDetails"'));
  assert.ok(help.includes('id="textFontLicense"'));
  assert.ok(help.includes('id="runtimeDetailsSection"'));
  assert.ok(help.indexOf('id="licenseDetails"') < help.indexOf('data-bk-about>'), 'License appears above build info');
});
