import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MUSIC_FILE_MAX_BYTES,
  validateMusicFile,
  validateMusicTitle,
  validateMusicUpload
} from '../src/domain/music-track.js';
import {
  formatBytes,
  formatListeningTime,
  summarizeMusic
} from '../src/domain/music-statistics.js';

test('music track validation rejects extensionless non-audio files with an empty MIME type', () => {
  assert.equal(validateMusicFile({ type: '', name: 'notes.txt', size: 12 }).ok, false);
  assert.equal(validateMusicFile({ type: '', name: 'track.mp3', size: 12 }).ok, true);
  assert.equal(validateMusicFile({ type: 'audio/mpeg', name: 'track.bin', size: 12 }).ok, true);
});

test('music upload validation preserves title, file and size constraints', () => {
  const file = { type: 'audio/mpeg', name: 'track.mp3', size: MUSIC_FILE_MAX_BYTES };
  assert.deepEqual(validateMusicTitle('  Track  '), { ok: true, title: 'Track' });
  assert.equal(validateMusicUpload('Track', file).ok, true);
  assert.equal(validateMusicUpload('   ', file).ok, false);
  assert.equal(validateMusicFile({ ...file, size: MUSIC_FILE_MAX_BYTES + 1 }).ok, false);
});

test('music statistics clamp negative daily values and reject non-finite formatting inputs', () => {
  const stats = summarizeMusic([
    { plays: 2, dailyPlays: { '2026-12-28': -5 } }
  ], new Date('2026-12-28T12:00:00'));
  assert.equal(stats.today, 0);
  assert.equal(stats.week, 0);
  assert.equal(formatListeningTime(Infinity), '0 ч 0 мин');
  assert.equal(formatBytes(Infinity), '0 Б');
});
