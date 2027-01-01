import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const pages = path.join(root, 'cloudflare-pages');
const checkedInPagesHeaders = fs.readFileSync(path.join(pages, '_headers'), 'utf8');

test('Cloudflare build emits only public RIM client assets', () => {
  execFileSync(process.execPath, ['scripts/build-cloudflare.mjs'], { cwd: root, stdio: 'pipe' });
  assert.ok(fs.existsSync(path.join(dist, 'index.html')));
  assert.ok(fs.existsSync(path.join(dist, 'src/app.js')));
  assert.ok(fs.existsSync(path.join(dist, 'assets/css/rim.css')));
  assert.ok(fs.existsSync(path.join(dist, 'manifest.json')));
  const appBundle = path.join(dist, 'assets/js/rim-app.bundle.js');
  assert.ok(fs.existsSync(appBundle), 'the browser app entry bundle must exist');
  assert.ok(fs.statSync(appBundle).size < 2 * 1024 * 1024,
    'the initial app bundle must stay below 2 MiB; heavy on-demand SDK code belongs in split chunks');
  const appChunks = path.join(dist, 'assets/js/chunks');
  assert.ok(fs.existsSync(appChunks) && fs.readdirSync(appChunks).length > 0,
    'dynamic imports must be emitted as separately loadable ESM chunks');
  assert.ok(fs.existsSync(path.join(pages, 'index.html')));
  assert.ok(fs.existsSync(path.join(pages, '_headers')));
  const workerHeaders = fs.readFileSync(path.join(dist, '_headers'), 'utf8');
  const pagesHeaders = fs.readFileSync(path.join(pages, '_headers'), 'utf8');
  for (const [target, headers] of [['Workers', workerHeaders], ['Pages', pagesHeaders]]) {
    assert.match(headers, /X-Frame-Options: DENY/, `${target} must receive clickjacking protection`);
    assert.match(headers, /Content-Security-Policy: default-src 'self'/, `${target} HTML responses must receive a document-level CSP`);
    assert.match(headers, /object-src 'none'/, `${target} must disable plugin content`);
    assert.match(headers, /base-uri 'self'/, `${target} must restrict base URL injection`);
    assert.match(headers, /frame-ancestors 'none'/, `${target} must prevent framing`);
    assert.match(headers, /connect-src 'self' https: wss:/, `${target} must allow Supabase HTTPS and Realtime WSS endpoints`);
  }
  assert.equal(workerHeaders, pagesHeaders, 'Worker and Pages deployment headers must stay identical');
  assert.match(checkedInPagesHeaders, /Content-Security-Policy: default-src 'self'/, 'the committed Pages deployment artifact must not lag behind the document policy');
  assert.match(checkedInPagesHeaders, /\/assets\/js\/e2e\/\*\.js/, 'the committed Pages artifact must retain the isolated worker policy');
  assert.match(workerHeaders, /\/assets\/js\/e2e\/\*\.js[\s\S]*Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'/, 'the isolated SQLite worker must retain its own restrictive worker-response CSP');
  assert.equal((workerHeaders.match(/Content-Security-Policy:/g) || []).length, 2, 'emit one document policy plus the dedicated E2E worker policy');
  for (const privateEntry of ['supabase', 'tests', 'docs', 'sql', 'scripts', 'package.json', 'wrangler.jsonc']) {
    assert.equal(fs.existsSync(path.join(dist, privateEntry)), false, `${privateEntry} must not be deployed as a public asset`);
  }
  const publicFiles = [];
  const walk = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else publicFiles.push(file);
    }
  };
  walk(dist);
  // The static source tree intentionally excludes every JS compatibility output
  // whose TypeScript source is bundled into the application. Compare the remaining
  // JavaScript-only modules with the source tree instead of relying on a brittle
  // total file-count threshold that changes as modules migrate to TypeScript.
  const expectedSourceModules = [];
  const walkExpectedSourceModules = dir => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walkExpectedSourceModules(file);
      else if (entry.isFile() && entry.name.endsWith('.js') &&
        !fs.existsSync(file.slice(0, -3) + '.ts')) {
        expectedSourceModules.push(path.relative(root, file).split(path.sep).join('/'));
      }
    }
  };
  walkExpectedSourceModules(path.join(root, 'src'));
  const deployedSourceModules = publicFiles
    .map(file => path.relative(dist, file).split(path.sep).join('/'))
    .filter(file => file.startsWith('src/') && file.endsWith('.js'))
    .sort();
  assert.deepEqual(deployedSourceModules, expectedSourceModules.sort(),
    'the deployment must retain every JavaScript-only source module and omit generated TS compatibility shims');
  assert.equal(publicFiles.some(file => file.endsWith('.ts')), false, 'TypeScript server functions must not leak into the static bundle');
  for (const privateEntry of ['supabase', 'tests', 'docs', 'scripts', 'package.json', 'wrangler.jsonc']) {
    assert.equal(fs.existsSync(path.join(pages, privateEntry)), false, `${privateEntry} must not exist in the Pages upload root`);
  }
  const pagesFiles = [];
  const walkPages = dir => { for (const entry of fs.readdirSync(dir, { withFileTypes: true })) { const file = path.join(dir, entry.name); if (entry.isDirectory()) walkPages(file); else pagesFiles.push(file); } };
  walkPages(pages);
  const deployedPagesSourceModules = pagesFiles
    .map(file => path.relative(pages, file).split(path.sep).join('/'))
    .filter(file => file.startsWith('src/') && file.endsWith('.js'))
    .sort();
  assert.deepEqual(deployedPagesSourceModules, expectedSourceModules.sort(),
    'the Pages upload root must retain every JavaScript-only source module and omit generated TS compatibility shims');
  assert.equal(pagesFiles.some(file => /\.(?:ts|tsx|jsonc?)$/i.test(file) && !file.endsWith('manifest.json')), false, 'Pages upload root must contain no TypeScript or Wrangler config');
});

test('production build refuses to fall back to stale browser bundles', () => {
  const buildScript = fs.readFileSync(path.join(root, 'scripts/build-cloudflare.mjs'), 'utf8');
  assert.match(buildScript, /production build requires the locked esbuild dependency/i);
  assert.match(buildScript, /refusing to publish an unbundled or stale browser app/i);
  assert.match(buildScript, /throw new Error\([\s\S]*?\{ cause: error \}/);
});

test('Wrangler config points at the generated static asset directory', () => {
  const config = fs.readFileSync(path.join(root, 'wrangler.jsonc'), 'utf8');
  assert.match(config, /"name"\s*:\s*"rim"/);
  assert.match(config, /"directory"\s*:\s*"\.\/dist"/);
});

test('package scripts provide separate Cloudflare build and deploy commands', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['build:cloudflare'], 'node scripts/build-cloudflare.mjs');
  assert.equal(pkg.scripts['deploy:cloudflare'], 'npm run deploy:worker');
  assert.match(pkg.scripts['deploy:worker'], /build:cloudflare.*deploy:wrangler/);
  assert.match(pkg.scripts['deploy:wrangler'], /wrangler@4\.165\.0 deploy/);
  assert.equal(pkg.scripts['build:pages'], 'npm run build:cloudflare');
});
