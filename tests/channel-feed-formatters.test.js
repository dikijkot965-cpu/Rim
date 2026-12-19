import test from 'node:test';
import assert from 'node:assert/strict';
import { formatWhen, formatPostDay, formatPostTime } from '../src/application/channel-feed-formatters.js';

test('formatWhen returns a readable timestamp and rejects invalid values', () => {
  const timestamp = '2026-12-20T10:15:00.000Z';
  assert.equal(formatWhen(timestamp), new Date(timestamp).toLocaleString('ru-RU'));
  assert.equal(formatWhen(null), '—');
  assert.equal(formatWhen('not-a-date'), '—');
  assert.equal(formatWhen(Symbol('invalid')), '—');
});

test('formatPostDay uses the supplied local calendar day for today and yesterday', () => {
  const now = new Date(2026, 11, 20, 16, 0, 0);
  assert.equal(formatPostDay(new Date(2026, 11, 20, 8, 0, 0), now), 'Сегодня');
  assert.equal(formatPostDay(new Date(2026, 11, 19, 8, 0, 0), now), 'Вчера');
  assert.equal(formatPostDay('invalid', now), 'Без даты');
  assert.equal(formatPostDay(Symbol('invalid'), now), 'Без даты');
});

test('formatPostTime preserves locale formatting and rejects invalid values', () => {
  const timestamp = '2026-12-20T10:15:00.000Z';
  assert.equal(
    formatPostTime(timestamp),
    new Date(timestamp).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  );
  assert.equal(formatPostTime('invalid'), '—');
  assert.equal(formatPostTime(Symbol('invalid')), '—');
});
