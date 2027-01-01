import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const source = read('../src/index.template.html');
const app = JSON.parse(read('../app.config.json'));
const runtime = JSON.parse(read('../runtime.lock.json'));
const readme = read('../README.md');
const readmeJa = read('../README.ja.md');
const repositoryCheck = read('../scripts/check-repository.ps1');
const buildWorkflow = read('../.github/workflows/build-standalone.yml');
const deployWorkflow = read('../.github/workflows/deploy-pages.yml');
const buildBat = read('../build-standalone.bat');
const buildPs1 = read('../build-standalone.ps1');

assert.equal(app.version, '1.2.7', 'Release version mismatch.');
assert.equal(app.build.blockRuntimeNetwork, true, 'Runtime network blocking must remain enabled.');
assert.equal(app.build.output, 'dist/index.html', 'ST output path changed unexpectedly.');
assert.equal(app.build.multiThreadOutput, 'dist/index.mt.html', 'MT output path changed unexpectedly.');
assert.equal(runtime.builderVersion, '1.10.2', 'FFmpeg WASM Builder v1.10.2 release pin is required.');
assert.equal(runtime.profile, 'ffmpeg-filter-builder', 'Runtime profile changed unexpectedly.');
for (const variant of ['single-thread', 'multi-thread']) {
  assert.match(runtime.variants[variant].sha256, /^[a-f0-9]{64}$/, `${variant} runtime SHA-256 is invalid.`);
}

assert.ok(source.includes('<div class="footer-meta"><span>v<!--BK:VERSION--></span>'), 'Footer must use the version from app.config.json.');
assert.ok(source.includes("connect-src 'none'"), 'CSP runtime network block missing.');
assert.ok(!/<script[^>]+src\s*=\s*["']https?:\/\//i.test(source), 'External runtime script URL detected.');
assert.ok(!/<link[^>]+href\s*=\s*["']https?:\/\//i.test(source), 'External runtime stylesheet URL detected.');
assert.ok(source.includes('GRAPH_SCHEMA_VERSION=4'), 'Graph schemaVersion 4 must be active.');
assert.ok(source.includes('function migrateGraphToV4(graph)'), 'Legacy Graph migration path is missing.');
assert.ok(source.includes('LEGACY_GRAPH_SCHEMA_VERSION=3'), 'schemaVersion 3 compatibility marker is missing.');
assert.ok(source.includes('state.workspace.positions=clone(project.workspace?.positions||{})'), 'v1.0.0 workspace compatibility path is missing.');
assert.ok(source.includes('state.workspace.viewport=normalizeGraphViewport(project.workspace?.viewport)'), 'Optional workspace viewport import is missing.');

const stablePayload = source.match(/function stableGraphPayload\(graph=state\.graph\)\{([\s\S]*?)\n      \}/);
assert.ok(stablePayload, 'Graph hash payload implementation missing.');
assert.ok(!stablePayload[1].includes('workspace'), 'Workspace state must not affect Graph Hash.');

assert.ok(source.includes('class="graph-zoom-control"'), 'Zoom controls must render as one segmented control.');
assert.ok(source.includes('graph-canvas-sidebar-toggle'), 'Palette toggle must live on the canvas row.');
assert.ok(source.includes('graph-canvas-inspector-toggle'), 'Inspector reopen control must live on the canvas row.');
assert.ok(source.includes('syncWorkspaceSidebarToggleVisibility'), 'Collapsed-only sidebar reopen controls are missing.');
assert.ok(source.includes("AppConfirm.ask({title:t('resetConfirmTitle')"), 'Graph reset must use the confirmation dialog.');
assert.ok(source.includes('window.AppConfirm=Object.freeze({ask})'), 'Confirmation dialog runtime API missing.');
assert.ok(source.includes('.preview-shell.has-video'), 'Preview video must use the full-frame sizing rule.');
assert.ok(source.includes('z-index: 170'), 'Toast must stay above the floating graph workspace.');
assert.ok(!source.includes('id="sampleGraphButton"'), 'Legacy graph sample shortcut must be removed from the release UI.');

for (const marker of [
  'id="graphWorkspaceBackdrop"',
  'id="paletteSearchInput"',
  'id="inspectorContext"',
  'function ensureWorkspacePositions(order)',
  'function normalizeConnectionPair(',
  'function nearestConnectionTarget(',
  'id="graphMinimap"',
  'function renderMiniMap()',
  'id="mobileSheetBackdrop"',
  'id="mobilePopoverBackdrop"',
  'id="mobileActionBar"',
  'id="mobileRecipeButton"',
  'id="mobileRecipeGrid"',
  'id="mobileInspectorDoneButton"',
  'function renderMobileRecipeGrid()',
  'function syncMobileActionBar()',
  'function startTouchPinch()',
  'function updateTouchPinch()',
  'id="previewButton"',
  'id="fullRenderButton"'
]) assert.ok(source.includes(marker), `Release feature marker missing: ${marker}`);

for (const doc of [readme, readmeJa]) {
  const headings = doc.match(/^## v[0-9]+\.[0-9]+\.[0-9]+$/gm);
  assert.equal(new Set(headings).size, headings.length, 'README has duplicate version headings');
}
assert.ok(readme.includes('v1.2.7'), 'English README is not synchronized to v1.2.7.');
assert.ok(readmeJa.includes('v1.2.7'), 'Japanese README is not synchronized to v1.2.7.');
assert.ok(readme.includes('Version in this branch: **v1.2.7**'), 'English README must advertise the Stable status.');
assert.ok(readmeJa.includes('このブランチのバージョン: **v1.2.7**'), 'Japanese README must advertise the Stable status.');
assert.ok(!readme.includes('v1.1.0-beta.3'), 'English README still advertises beta.3.');
assert.ok(!readmeJa.includes('v1.1.0-beta.3'), 'Japanese README still advertises beta.3.');

assert.ok(repositoryCheck.includes('1.2.7'), 'Repository checker version is not synchronized.');
assert.ok(repositoryCheck.includes('tests\\release-smoke.mjs'), 'Repository checker must require the baseline regression test.');
assert.ok(repositoryCheck.includes('tests\\stable-release-smoke.mjs'), 'Repository checker must require the Stable gate.');
assert.ok(repositoryCheck.includes('tests\\template-script-syntax-smoke.mjs'), 'Repository checker must require the inline script syntax test.');
assert.ok(buildBat.includes('v1.2.7'), 'Windows build entry point version is not synchronized.');
assert.ok(buildPs1.includes('v1.2.7'), 'PowerShell build version is not synchronized.');
assert.ok(buildPs1.includes('ffmpeg-filter-builder.html'), 'PowerShell build must refresh the root ST standalone alias.');
assert.ok(buildPs1.includes('ffmpeg-filter-builder.mt.html'), 'PowerShell build must refresh the root MT standalone alias.');
assert.ok(buildPs1.includes('Root standalone aliases refreshed and verified.'), 'Root standalone alias verification is missing.');
for (const workflow of [buildWorkflow, deployWorkflow]) {
  assert.ok(workflow.includes('node ./tests/release-smoke.mjs'), 'Workflow does not run the baseline regression test.');
  assert.ok(workflow.includes('node ./tests/stable-release-smoke.mjs'), 'Workflow does not run the Stable gate.');
  assert.ok(workflow.includes('node ./tests/mobile-workspace-smoke.mjs'), 'Workflow does not run the mobile regression test.');
  assert.ok(workflow.includes('node ./tests/template-script-syntax-smoke.mjs'), 'Workflow does not run the inline script syntax regression test.');
  assert.ok(workflow.includes('node ./tests/connection-minimap-smoke.mjs'), 'Workflow does not run the MiniMap regression test.');
  assert.ok(workflow.includes('node ./tests/multi-input-schema-smoke.mjs'), 'Workflow does not run the schema v4 migration test.');
  assert.ok(workflow.includes('node ./tests/multi-input-ui-smoke.mjs'), 'Workflow does not run the Multiple Input UI test.');
  assert.ok(workflow.includes('node ./tests/multi-input-drop-smoke.mjs'), 'Workflow does not run the Canvas Drop / Missing Input test.');
  assert.ok(workflow.includes('ffmpeg-filter-builder.html'), 'Workflow artifact must include the root ST standalone alias.');
  assert.ok(workflow.includes('ffmpeg-filter-builder.mt.html'), 'Workflow artifact must include the root MT standalone alias.');
}

console.log('[OK] v1.2.0 baseline regression contract passed.');
