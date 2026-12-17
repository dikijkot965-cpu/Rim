import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = path => readFile(new URL('../' + path, import.meta.url), 'utf8');

test('Python music sidecar uses ytmusicapi for metadata search and yt-dlp in skip-download mode', async () => {
  const source = await read('services/music-api/app/main.py');
  const requirements = await read('services/music-api/requirements.txt');
  assert.match(requirements, /ytmusicapi/);
  assert.match(requirements, /yt-dlp/);
  assert.match(source, /ytm\.search/);
  assert.match(source, /filter="songs"/);
  assert.match(source, /filter="videos"/);
  assert.match(source, /MAX_RESULTS = 50/);
  assert.match(source, /"skip_download": True/);
  assert.match(source, /"extract_flat": False/);
  assert.match(source, /metadata[- ]inspection[- ]only/i);
  assert.doesNotMatch(source, /info\.get\(["']formats["']\)/);
});

test('Python music sidecar restricts yt-dlp inspection to HTTPS YouTube hosts', async () => {
  const source = await read('services/music-api/app/main.py');
  assert.match(source, /def is_allowed_youtube_url/);
  assert.match(source, /parsed\.scheme == "https"/);
  assert.match(source, /allowed_hosts = \{"youtube\.com"/);
  assert.match(source, /Only HTTPS YouTube URLs are accepted/);
  assert.match(source, /not parsed\.username/);
  assert.match(source, /not parsed\.password/);
  assert.match(source, /port in \(None, 443\)/);
});

test('FFmpeg conversion is opt-in, bounded, and does not invoke a shell', async () => {
  const source = await read('services/music-api/app/main.py');
  assert.match(source, /ENABLE_CONVERSION = .*false/);
  assert.match(source, /MAX_UPLOAD_BYTES = 25 \* 1024 \* 1024/);
  assert.match(source, /create_subprocess_exec/);
  assert.match(source, /_conversion_semaphore = asyncio\.Semaphore\(2\)/);
  assert.match(source, /\"-fs\", str\(MAX_CONVERTED_BYTES\)/);
  assert.doesNotMatch(source, /create_subprocess_shell/);
  assert.match(source, /timeout=60/);
  assert.match(source, /-codec:a", "libmp3lame"/);
});

test('MusicBrainz requests are serialized and rate-limited', async () => {
  const source = await read('services/music-api/app/main.py');
  assert.match(source, /_musicbrainz_lock = asyncio\.Lock\(\)/);
  assert.match(source, /await asyncio\.sleep\(delay\)/);
  assert.match(source, /1\.05/);
  assert.match(source, /MUSICBRAINZ_USER_AGENT/);
  assert.match(source, /\"score\": row.get\(\"score\", 0\)/);
});

test('music API container keeps the Python sidecar outside the static browser asset build', async () => {
  const build = await read('scripts/build-cloudflare.mjs');
  const dockerfile = await read('services/music-api/Dockerfile');
  assert.match(dockerfile, /apt-get install .*ffmpeg/);
  assert.match(dockerfile, /USER rim-music/);
  assert.doesNotMatch(build, /services\/music-api/);
});


test('music API CI verifies FFmpeg and the health endpoint inside the built container', async () => {
  const workflow = await read('.github/workflows/music-api-check.yml');
  assert.match(workflow, /docker build -t rim-music-api:ci services\/music-api/);
  assert.match(workflow, /docker run --rm --entrypoint ffmpeg rim-music-api:ci -version/);
  assert.match(workflow, /docker run -d --name rim-music-api-ci/);
  assert.match(workflow, /127\.0\.0\.1:8080\/v1\/health/);
  assert.match(workflow, /d\['conversionEnabled'\] is False/);
  assert.doesNotMatch(workflow, /^\s*ffmpeg -version\s*$/m,
    'the Ubuntu host is not the deployment container and must not be expected to provide FFmpeg');
});

test('music API dependency verification runs weekly and installs latest compatible versions', async () => {
  const workflow = await read('.github/workflows/music-api-check.yml');
  assert.match(workflow, /cron: "23 6 \* \* 1"/);
  assert.match(workflow, /pip install --upgrade -r services\/music-api\/requirements\.txt/);
  assert.match(workflow, /docker build -t rim-music-api:ci services\/music-api/);
  assert.match(workflow, /workflow_dispatch/);
});

test('current music sidecar exposes the complete catalog and conversion route surface', async () => {
  const source = await read('services/music-api/app/main.py');
  assert.match(source, /app\.get\("\/v1\/health"\)/);
  assert.match(source, /app\.get\("\/v1\/search"\)/);
  assert.match(source, /app\.get\("\/v1\/metadata"\)/);
  assert.match(source, /app\.get\("\/v1\/inspect"\)/);
  assert.match(source, /app\.post\("\/v1\/convert"\)/);
  assert.match(source, /ENABLE_CONVERSION = .*false/);
});

test('runtime diagnostics version stays aligned with the package release', async () => {
  const pkg = JSON.parse(await read('package.json'));
  const app = await read('src/app.js');
  const loggerVersion = app.match(/new Logger\(\{\s*version:\s*['"]([^'"]+)['"]\s*\}\)/)?.[1];
  const publicVersion = app.match(/window\.RIM\s*=\s*Object\.freeze\(\{\s*version:\s*['"]([^'"]+)['"]/)?.[1];
  const readyVersion = app.match(/new CustomEvent\(['"]rim:ready['"],\s*\{\s*detail:\s*\{\s*version:\s*['"]([^'"]+)['"]/)?.[1];
  assert.equal(loggerVersion, pkg.version);
  assert.equal(publicVersion, pkg.version);
  assert.equal(readyVersion, pkg.version);
});


test('music API per-IP rate limiter has bounded key cardinality and fails closed at capacity', async () => {
  const source = await read('services/music-api/app/main.py');
  assert.match(source, /MAX_RATE_LIMIT_KEYS = 5000/);
  assert.match(source, /OrderedDict\[str, deque\[float\]\]/);
  assert.match(source, /Rate limit capacity reached; retry later/);
  assert.match(source, /expired_keys = \[/);
  assert.match(source, /now - stale_events\[-1\] > RATE_WINDOW_SECONDS/);
  assert.match(source, /raise HTTPException\(status_code=429, detail="Rate limit capacity reached; retry later\."\)/);
  assert.match(source, /_request_times\.move_to_end\(key\)/);
});
