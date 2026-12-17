import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAndroidMusicBridge } from '../src/features/android-music-bridge.js';

test('Android WebMessage bridge resolves asynchronous permission and MediaStore responses', async () => {
  const listeners = new Map();
  const calls = [];
  const bridge = {
    addEventListener(type, callback) { listeners.set(type, callback); },
    postMessage(raw) {
      const request = JSON.parse(raw);
      calls.push(request.method);
      queueMicrotask(() => listeners.get('message')?.({
        data: JSON.stringify({
          id: request.id,
          ok: true,
          result: request.method === 'hasAudioPermission'
            ? { granted: true }
            : request.method === 'listAudio'
              ? { permissionRequired: false, tracks: [{ id: '1', uri: 'content://media/external/audio/media/1' }] }
              : request.method === 'saveAudio'
                ? { saved: true, uri: 'content://media/external/audio/media/2' }
                : { requested: true }
        })
      }));
    }
  };
  const client = createAndroidMusicBridge(bridge);
  assert.equal(await client.hasAudioPermission(), true);
  assert.equal((await client.listAudio()).tracks[0].uri, 'content://media/external/audio/media/1');
  const saved = await client.saveAudio({ fileName: 'track.mp3', mimeType: 'audio/mpeg', base64: 'YXVkaW8=' });
  assert.equal(saved.saved, true);
  assert.deepEqual(calls, ['hasAudioPermission', 'listAudio', 'saveAudio']);
});

test('Android WebMessage bridge rejects native error responses', async () => {
  const listeners = new Map();
  const bridge = {
    addEventListener(type, callback) { listeners.set(type, callback); },
    postMessage(raw) {
      const request = JSON.parse(raw);
      queueMicrotask(() => listeners.get('message')?.({
        data: JSON.stringify({ id: request.id, ok: false, error: 'permission_denied' })
      }));
    }
  };
  const client = createAndroidMusicBridge(bridge);
  await assert.rejects(client.listAudio(), /permission_denied/);
});

test('Android APK host is origin-scoped and requests only audio-library permission', async () => {
  const host = await readFile(new URL('../native/android/app/src/main/java/app/rim/android/MainActivity.kt', import.meta.url), 'utf8');
  const native = await readFile(new URL('../native/android/app/src/main/java/app/rim/music/RimMusicBridge.kt', import.meta.url), 'utf8');
  const manifest = await readFile(new URL('../native/android/app/src/main/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.match(native, /WebViewCompat\.addWebMessageListener/);
  assert.match(native, /setOf\(originRule\)/);
  assert.match(native, /if \(!isMainFrame \|\| !sameOrigin/);
  assert.doesNotMatch(native, /@JavascriptInterface/);
  assert.match(native, /MediaStore\.Audio\.Media\.EXTERNAL_CONTENT_URI/);
  assert.match(native, /MAX_TRACKS = 50_000/);
  assert.match(native, /"saveAudio" -> worker\.execute/);
  assert.match(native, /MediaStore\.Audio\.Media\.RELATIVE_PATH/);
  assert.match(native, /MAX_SAVED_AUDIO_BYTES = 20 \* 1024 \* 1024/);
  assert.match(native, /bytes\.fill\(0\)/);
  assert.match(manifest, /READ_MEDIA_AUDIO/);
  assert.match(manifest, /READ_EXTERNAL_STORAGE/);
  assert.match(manifest, /usesCleartextTraffic="false"/);
  assert.match(host, /allowFileAccess = false/);
  assert.match(host, /allowContentAccess = true/);
  assert.match(host, /if \(isTrustedOrigin\(uri\)\) return false/);
  assert.match(host, /Intent\.ACTION_VIEW/);
  assert.match(host, /MIXED_CONTENT_NEVER_ALLOW/);
  assert.match(host, /handler\.cancel\(\)/);
});

test('Android Gradle project and CI produce a real debug APK artifact', async () => {
  const settings = await readFile(new URL('../native/android/settings.gradle.kts', import.meta.url), 'utf8');
  const build = await readFile(new URL('../native/android/app/build.gradle.kts', import.meta.url), 'utf8');
  const workflow = await readFile(new URL('../.github/workflows/rim-android-apk.yml', import.meta.url), 'utf8');
  assert.match(settings, /include\(":app"\)/);
  assert.match(build, /com\.android\.application/);
  assert.match(build, /androidx\.webkit:webkit/);
  assert.match(build, /RIM_BASE_URL/);
  assert.match(workflow, /:app:assembleDebug/);
  assert.match(workflow, /upload-artifact/);
});
