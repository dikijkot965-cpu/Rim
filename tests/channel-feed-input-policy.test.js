import test from 'node:test';
import assert from 'node:assert/strict';
import { isCommentSwipeReplyGesture, sanitizeChannelMediaUrl } from '../src/application/channel-feed-input-policy.js';

test('comment swipe gesture requires a predominantly horizontal leftward movement', () => {
  assert.equal(isCommentSwipeReplyGesture({ x: 120, y: 20 }, { x: 50, y: 24 }), true);
  assert.equal(isCommentSwipeReplyGesture({ x: 120, y: 20 }, { x: 50, y: 90 }), false);
  assert.equal(isCommentSwipeReplyGesture({ x: 120, y: 20 }, { x: 90, y: 20 }), false);
  assert.equal(isCommentSwipeReplyGesture({ x: 120, y: 20 }, { x: 50, y: 20 }, 80), false);
});

test('malformed pointer coordinates and thresholds never trigger reply', () => {
  assert.equal(isCommentSwipeReplyGesture(null, { x: 0, y: 0 }), false);
  assert.equal(isCommentSwipeReplyGesture({ x: '120', y: 0 }, { x: 0, y: 0 }), false);
  assert.equal(isCommentSwipeReplyGesture({ x: 120, y: 0 }, { x: 0, y: NaN }), false);
  assert.equal(isCommentSwipeReplyGesture({ x: 120, y: 0 }, { x: 0, y: 0 }, 0), false);
  assert.equal(isCommentSwipeReplyGesture({ x: 120, y: 0 }, { x: 0, y: 0 }, '56'), false);
});

test('channel media URLs allow HTTP(S) and same-origin root-relative paths only', () => {
  assert.equal(sanitizeChannelMediaUrl('https://cdn.example.test/image.webp'), 'https://cdn.example.test/image.webp');
  assert.equal(sanitizeChannelMediaUrl('http://cdn.example.test/image.webp'), '');
  assert.equal(sanitizeChannelMediaUrl('http://127.0.0.1:54321/storage/image.webp'), 'http://127.0.0.1:54321/storage/image.webp');
  assert.equal(sanitizeChannelMediaUrl('/storage/v1/object/public/channel/image.webp'), '/storage/v1/object/public/channel/image.webp');
  assert.equal(sanitizeChannelMediaUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeChannelMediaUrl('data:image/svg+xml,<svg/>'), '');
  assert.equal(sanitizeChannelMediaUrl('//evil.example.test/image.webp'), '');
  assert.equal(sanitizeChannelMediaUrl('https://user:pass@cdn.example.test/image.webp'), '');
  assert.equal(sanitizeChannelMediaUrl('/\\evil.example.test/image.webp'), '');
  assert.equal(sanitizeChannelMediaUrl('/image.webp\n<script>'), '');
  assert.equal(sanitizeChannelMediaUrl(null), '');
});
