import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const migration = await readFile(new URL('../supabase/migrations/20261206085934_rim_fk_supporting_indexes_high_value.sql', import.meta.url), 'utf8');

test('E2E relay sender and target composite foreign keys have full child-side indexes', () => {
  assert.match(migration, /rim_e2e_relay_envelopes_sender_device_fk_idx[\s\S]*?\(sender_user_id, sender_device_id\)/i);
  assert.match(migration, /rim_e2e_relay_envelopes_target_device_fk_idx[\s\S]*?\(target_user_id, target_device_id\)/i);
});

test('feed poll option/poll composite foreign key has a matching child-side index', () => {
  assert.match(migration, /rim_feed_poll_votes_option_poll_fk_idx[\s\S]*?\(option_id, poll_id\)/i);
});
