import test from 'node:test';
import assert from 'node:assert/strict';
import { escapeChannelSearchPattern } from '../src/infrastructure/supabase/channel-feed-repository.js';

test('channel search treats SQL LIKE metacharacters as literal input', () => {
  assert.equal(escapeChannelSearchPattern('news'), 'news');
  assert.equal(escapeChannelSearchPattern('50%_off'), '50\\%\\_off');
  assert.equal(escapeChannelSearchPattern('a\\b'), 'a\\\\b');
  assert.equal(escapeChannelSearchPattern('  RIM  '), 'RIM');
});
