import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
test('public profile changes are in Supabase Realtime publication',()=>{
 const sql=readFileSync(join(root,'supabase/migrations/20261220161500_rim_profile_realtime_publication.sql'),'utf8');
 assert.match(sql,/alter publication supabase_realtime add table public\\.profiles/i);
 assert.match(sql,/pg_publication_tables/);
 assert.doesNotMatch(sql,/add table public\\.profile_private_details/i);
});
