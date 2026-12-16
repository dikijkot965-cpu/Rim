import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');

test('package, runtime API, module map, visible marker and primary cache busts share one release', () => {
  const pkg = JSON.parse(read('package.json'));
  const app = read('src/app.js');
  const map = JSON.parse(read('RIM_MODULE_MAP.json'));
  const html = read('index.html');
  const iteration = Number(pkg.version.match(/-iteration\.(\d+)$/)?.[1]);
  assert.ok(Number.isInteger(iteration) && iteration > 0);
  assert.equal(map.version, pkg.version);
  assert.ok(app.includes("new Logger({ version: '" + pkg.version + "' })"));
  assert.ok(app.includes("version: '" + pkg.version + "'"));
  assert.ok(app.includes("detail: { version: '" + pkg.version + "' }"));
  assert.ok(html.includes('RIM · 4.1.8 · Iteration ' + iteration));
  const cacheIterations = [...html.matchAll(/[?&]v=4\.1\.8\.(\d+)-(?:final\d+|push\d+)/g)].map(match => Number(match[1]));
  assert.ok(cacheIterations.length > 0, 'expected at least one primary build cache marker');
  assert.ok(cacheIterations.every(value => value === iteration), 'primary build cache markers must match package iteration');
});
