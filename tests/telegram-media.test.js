import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectTelegramMedia,
  collectPrivateTelegramImage,
  privateImageRejectionMessage,
  privateImageExtension,
  privateImageRejectionMessage,
  sniffPrivateImageMime,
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


test('private Telegram image parser accepts photos and allowlisted image documents only', () => {
  assert.equal(collectPrivateTelegramImage({ photo: [
    { file_id: 'small', file_size: 100 },
    { file_id: 'large', file_size: 200 }
  ] }).file_id, 'large');
  assert.equal(collectPrivateTelegramImage({ document: {
    file_id: 'doc-1', mime_type: 'image/png', file_name: 'proof.png'
  } }).mime_type, 'image/png');
  assert.equal(collectPrivateTelegramImage({ document: {
    file_id: 'doc-2', mime_type: 'application/pdf', file_name: 'report.pdf'
  } }), null);
  assert.equal(collectPrivateTelegramImage({ voice: { file_id: 'voice-1' } }), null);
});

test('private Telegram image signature validation rejects mismatched or arbitrary content', () => {
  assert.equal(sniffPrivateImageMime(new Uint8Array([0xff,0xd8,0xff,0,0,0,0,0,0,0,0,0])), 'image/jpeg');
  assert.equal(sniffPrivateImageMime(new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0,0,0,0])), 'image/png');
  assert.equal(sniffPrivateImageMime(new TextEncoder().encode('GIF89a123456')), 'image/gif');
  assert.equal(sniffPrivateImageMime(new TextEncoder().encode('RIFFxxxxWEBP')), 'image/webp');
  assert.equal(sniffPrivateImageMime(new TextEncoder().encode('not an image')), null);
  assert.equal(privateImageExtension('image/gif'), 'gif');
  assert.equal(privateImageExtension('image/svg+xml'), null);
});

test('private image permanent validation failures are acknowledged without webhook retries', () => {
  for (const code of ['telegram_private_image_too_large', 'telegram_media_too_large']) {
    assert.match(privateImageRejectionMessage(new Error(code)), /5 МБ/);
  }
  for (const code of [
    'telegram_private_image_type_mismatch',
    'telegram_private_image_type_unsupported',
    'telegram_file_path_invalid',
    'telegram_media_size_invalid',
    'telegram_media_empty'
  ]) {
    assert.match(privateImageRejectionMessage(new Error(code)), /формат изображения/);
  }
  assert.equal(privateImageRejectionMessage(new Error('telegram_file_download_failed')), null);
});


test('private Telegram image rejection helper returns safe user-facing messages', () => {
  assert.match(privateImageRejectionMessage(new Error('telegram_private_image_too_large')), /5 МБ/);
  assert.match(privateImageRejectionMessage(new Error('telegram_private_image_type_mismatch')), /формат изображения/);
  assert.match(privateImageRejectionMessage(new Error('telegram_photo_path_invalid')), /формат изображения/);
  assert.equal(privateImageRejectionMessage(new Error('network_timeout')), null);
});
