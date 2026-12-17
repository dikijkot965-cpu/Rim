import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectTelegramMedia,
  isAllowedMediaMimeType,
  mimeTypeForExtension,
  readBoundedRequest,
  readBoundedResponse,
  safeMediaExtension,
  telegramBody
} from '../supabase/functions/telegram-channel-bridge/telegram-media.js';

test('generic binary documents do not inherit the TGS sticker extension', () => {
  assert.equal(safeMediaExtension('', 'application/octet-stream', 'document'), 'bin');
  assert.equal(safeMediaExtension('', 'application/octet-stream', 'sticker'), 'tgs');
  assert.equal(safeMediaExtension('documents/report.pdf', 'application/octet-stream', 'document'), 'pdf');
  assert.equal(safeMediaExtension('', 'image/jpeg', 'photo'), 'jpg');
  assert.equal(safeMediaExtension('', 'video/webm', 'sticker'), 'webm');
});

test('Telegram media collection keeps the largest photo and deduplicates file IDs', () => {
  const media = collectTelegramMedia({
    photo: [
      { file_id: 'photo-small', width: 100, height: 100 },
      { file_id: 'photo-large', width: 1200, height: 900 }
    ],
    video: { file_id: 'video-1', mime_type: 'video/mp4', duration: 12 },
    animation: { file_id: 'animation-1' },
    sticker: { file_id: 'sticker-1', is_animated: true, emoji: '✨' },
    voice: { file_id: 'voice-1' },
    document: { file_id: 'document-1' },
    paid_media: { media: [{ video: { file_id: 'video-1' } }] }
  });
  assert.equal(media.length, 6);
  assert.equal(media[0].file_id, 'photo-large');
  assert.equal(media.find(item => item.kind === 'sticker').mime_type, 'application/octet-stream');
  assert.equal(media.find(item => item.kind === 'sticker').is_animated, true);
});

test('bounded media reader rejects declared and streamed oversize payloads', async () => {
  await assert.rejects(
    readBoundedResponse(new Response(null, { headers: { 'content-length': '6' } }), 5),
    /telegram_media_too_large/
  );
  const streamed = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3, 4, 5, 6]));
      controller.close();
    }
  }));
  await assert.rejects(readBoundedResponse(streamed, 5), /telegram_media_too_large/);
});

test('bounded media reader accepts an exact-limit body and rejects an empty body', async () => {
  const exact = new Response(new Uint8Array([1, 2, 3, 4]));
  assert.deepEqual([...await readBoundedResponse(exact, 4)], [1, 2, 3, 4]);
  await assert.rejects(readBoundedResponse(new Response(new Uint8Array()), 4), /telegram_media_empty/);
});

test('Telegram post formatter preserves captions and private source links', () => {
  const body = telegramBody({
    chat: { id: -1001234567890 },
    message_id: 42,
    caption: '  Пример публикации  '
  }, true);
  assert.match(body, /^Пример публикации/);
  assert.match(body, /https:\/\/t\.me\/c\/1234567890\/42/);
  assert.equal(telegramBody({ message_id: 1 }, false), '[Публикация из Telegram]');
});


test('bounded request reader rejects declared and streamed oversize request bodies', async () => {
  await assert.rejects(
    readBoundedRequest(new Request('https://rim.invalid', { method: 'POST', headers: { 'content-length': '6' }, body: '123456' }), 5),
    /request_too_large/
  );
  const streamed = new Request('https://rim.invalid', {
    method: 'POST',
    body: new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('123456'));
        controller.close();
      }
    }),
    duplex: 'half'
  });
  await assert.rejects(readBoundedRequest(streamed, 5), /request_too_large/);
});

test('bounded request reader accepts a request at the exact byte limit', async () => {
  const request = new Request('https://rim.invalid', { method: 'POST', body: '12345' });
  assert.equal(await readBoundedRequest(request, 5), '12345');
});

test('MIME lookup for extension is exported and handles unknown extensions safely', () => {
  assert.equal(mimeTypeForExtension('pdf'), 'application/pdf');
  assert.equal(mimeTypeForExtension('webm'), 'video/webm');
  assert.equal(mimeTypeForExtension('tgs'), null);
  assert.equal(mimeTypeForExtension('unknown'), null);
});


test('Telegram bridge MIME allowlist accepts supported media and downgrades unknown types', () => {
  for (const mime of [
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime',
    'audio/mpeg', 'audio/mp4', 'audio/ogg', 'audio/aac', 'audio/wav',
    'application/pdf', 'application/zip', 'application/octet-stream'
  ]) assert.equal(isAllowedMediaMimeType(mime), true, mime);
  assert.equal(isAllowedMediaMimeType('IMAGE/PNG'), true);
  assert.equal(isAllowedMediaMimeType('text/html'), false);
  assert.equal(isAllowedMediaMimeType('application/x-msdownload'), false);
  assert.equal(isAllowedMediaMimeType(''), false);
  assert.equal(isAllowedMediaMimeType(null), false);
});
