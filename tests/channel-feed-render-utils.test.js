import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, getReactionCategory, sum } from '../src/application/channel-feed-render-utils.js';

test('escapeHtml encodes every HTML-significant character and preserves ordinary text', () => {
  assert.equal(escapeHtml('<&>"\''), '&lt;&amp;&gt;&quot;&#39;');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(42), '42');
  assert.equal(escapeHtml('RIM — канал'), 'RIM — канал');
});

test('getReactionCategory groups supported emoji and falls back to symbols', () => {
  assert.equal(getReactionCategory('😀'), 'faces');
  assert.equal(getReactionCategory('❤️'), 'hearts');
  assert.equal(getReactionCategory('🐱'), 'animals');
  assert.equal(getReactionCategory('🍕'), 'food');
  assert.equal(getReactionCategory('🌹'), 'nature');
  assert.equal(getReactionCategory('⚽'), 'activity');
  assert.equal(getReactionCategory('🏀'), 'activity');
  assert.equal(getReactionCategory('🏆'), 'activity');
  assert.equal(getReactionCategory('🚀'), 'travel');
  assert.equal(getReactionCategory('👑'), 'symbols');
});

test('sum preserves empty, missing and numeric-string aggregation semantics', () => {
  assert.equal(sum([{ count: 2 }, { count: '3' }, { count: null }], 'count'), 5);
  assert.equal(sum([], 'count'), 0);
  assert.equal(sum(null, 'count'), 0);
});
