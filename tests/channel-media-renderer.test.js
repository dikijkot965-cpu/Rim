import test from 'node:test';
import assert from 'node:assert/strict';
import { renderChannelPostMedia } from '../src/application/channel-media-renderer.js';

test('renders image attachments with escaped labels and accessible open controls', () => {
  const html = renderChannelPostMedia({
    media_items: [{ kind: 'photo', mime_type: 'image/webp', media_url: 'https://cdn.example.test/photo.webp', file_name: '<photo>.webp' }]
  });
  assert.match(html, /rim-cf-post-media/);
  assert.match(html, /data-rim-cf-action="open-media"/);
  assert.ok(html.includes('src="https://cdn.example.test/photo.webp"'));
  assert.match(html, /&lt;photo&gt;\.webp/);
  assert.doesNotMatch(html, /<photo>/);
});

test('renders video, audio and document attachments using native media controls', () => {
  const video = renderChannelPostMedia({ media_items: [{ kind: 'video', mime_type: 'video/mp4', media_url: 'https://cdn.example.test/clip.mp4' }] });
  const audio = renderChannelPostMedia({ media_items: [{ kind: 'voice', mime_type: 'audio/ogg', media_url: 'https://cdn.example.test/voice.ogg' }] });
  const document = renderChannelPostMedia({ media_items: [{ kind: 'document', mime_type: 'application/pdf', media_url: 'https://cdn.example.test/file.pdf', file_name: 'report.pdf', file_size: 2048 }] });
  assert.match(video, /<video[^>]+controls/);
  assert.match(audio, /<audio class="audio" controls/);
  assert.match(document, /download="report\.pdf"/);
  assert.match(document, /2 КБ/);
});

test('rejects unsafe URLs and keeps an unavailable attachment placeholder', () => {
  const html = renderChannelPostMedia({
    media_items: [
      { kind: 'photo', mime_type: 'image/png', media_url: 'javascript:alert(1)' },
      { kind: 'document', media_url: '//attacker.example/file' }
    ]
  });
  assert.equal((html.match(/rim-cf-media-unavailable/g) || []).length, 2);
  assert.doesNotMatch(html, /javascript:|attacker\.example/);
});

test('does not render NaN or negative attachment sizes', () => {
  const html = renderChannelPostMedia({
    media_items: [{ kind: 'document', media_url: '/storage/channel/file.bin', file_size: 'not-a-size', file_name: 'file.bin' }]
  });
  assert.doesNotMatch(html, /NaN КБ|-[0-9]+ КБ/);
});

test('supports the legacy single-image field and empty posts', () => {
  assert.match(renderChannelPostMedia({ image_url: 'https://cdn.example.test/legacy.jpg' }), /legacy\.jpg/);
  assert.equal(renderChannelPostMedia({ body: 'text only' }), '');
});

test('malformed attachment rows never throw or create unsafe markup', () => {
  const html = renderChannelPostMedia({ media_items: [null, 42, 'not-an-object', { media_url: 'javascript:alert(1)' }] });
  assert.equal((html.match(/rim-cf-media-unavailable/g) || []).length, 4);
  assert.doesNotMatch(html, /javascript:|undefined|NaN/);
  assert.equal(renderChannelPostMedia(null), '');
  assert.equal(renderChannelPostMedia(undefined), '');
});
