import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const narrative = fs.readFileSync(new URL('../supabase/archive/unapplied/20261218006000_rim_zladen_rail_quest_narrative_expansion.sql', import.meta.url), 'utf8');

test('rail quest includes the requested political and wartime pressure themes', () => {
  for (const phrase of ['ролика Алексея Навального','революции','Беспилотник и пожар','трое работников погибают','Мобилизация затрагивает подрядчиков','Рабочие объявляют забастовку','Доклад наверх после происшествия']) {
    assert.ok(narrative.toLowerCase().includes(phrase.toLowerCase()), 'missing story element: ' + phrase);
  }
  assert.match(narrative, /jsonb/);
  assert.match(narrative, /on conflict\(event_key\) do update/);
  assert.doesNotMatch(narrative, /координат|маршрут атаки|точк[аи] входа|наведение/iu);
});
