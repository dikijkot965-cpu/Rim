import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const migration = fs.readFileSync(
  path.join(root, 'supabase/migrations/20261130053932_rim_iteration_195_profile_data_constraints.sql'),
  'utf8'
);

test('profile database constraints enforce the UI bio and name-color contract', () => {
  assert.match(migration, /char_length\(bio\) <= 500/i);
  assert.ok(migration.includes("check (name_color ~ '^#[0-9A-Fa-f]{6}
  assert.match(migration, /validate constraint profiles_bio_length/i);
  assert.match(migration, /validate constraint profiles_name_color_format/i);
});
)"));
  assert.match(migration, /validate constraint profiles_bio_length/i);
  assert.match(migration, /validate constraint profiles_name_color_format/i);
});
