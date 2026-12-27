import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  RECOVERY_WORDS,
  RECOVERY_WORDS_12,
  createRecoveryPhrase,
  normalizeRecoveryPhrase,
  validateRecoveryPhrase
} from '../src/domain/recovery-phrase.js';

function deterministicCrypto() {
  return {
    getRandomValues(bytes) {
      for (let index = 0; index < bytes.length; index += 1) {
        bytes[index] = (index * 37 + 11) & 0xff;
      }
      return bytes;
    },
    subtle: webcrypto.subtle
  };
}

test('recovery dictionaries have exact, unique format sizes', () => {
  assert.equal(RECOVERY_WORDS.length, 256);
  assert.equal(new Set(RECOVERY_WORDS).size, 256);
  assert.equal(RECOVERY_WORDS_12.length, 2048);
  assert.equal(new Set(RECOVERY_WORDS_12).size, 2048);
});

test('24-word phrase generation round-trips and rejects checksum tampering', async () => {
  const cryptoRef = deterministicCrypto();
  const phrase = await createRecoveryPhrase(cryptoRef, 24);
  const words = phrase.split(' ');
  assert.equal(words.length, 24);
  assert.ok(words.every(word => RECOVERY_WORDS.includes(word)));
  assert.equal(await validateRecoveryPhrase(phrase, cryptoRef), true);

  const changed = [...words];
  const lastIndex = RECOVERY_WORDS.indexOf(changed.at(-1));
  changed[changed.length - 1] = RECOVERY_WORDS[lastIndex ^ 1];
  assert.equal(await validateRecoveryPhrase(changed.join(' '), cryptoRef), false);
});

test('12-word phrase generation round-trips and rejects checksum tampering', async () => {
  const cryptoRef = deterministicCrypto();
  const phrase = await createRecoveryPhrase(cryptoRef, 12);
  const words = phrase.split(' ');
  assert.equal(words.length, 12);
  assert.ok(words.every(word => RECOVERY_WORDS_12.includes(word)));
  assert.equal(await validateRecoveryPhrase(phrase, cryptoRef), true);

  const changed = [...words];
  const lastIndex = RECOVERY_WORDS_12.indexOf(changed.at(-1));
  changed[changed.length - 1] = RECOVERY_WORDS_12[lastIndex ^ 1];
  assert.equal(await validateRecoveryPhrase(changed.join(' '), cryptoRef), false);
});

test('phrase normalization is deterministic and validation fails closed', async () => {
  assert.equal(normalizeRecoveryPhrase('  AMBER\tANCHOR\nAPPLE  '), 'amber anchor apple');
  const cryptoRef = deterministicCrypto();
  assert.equal(await validateRecoveryPhrase('not-a-valid-phrase', cryptoRef), false);
  assert.equal(await validateRecoveryPhrase(123, cryptoRef), false);
  assert.equal(await validateRecoveryPhrase('amber', null), false);
});

test('phrase generation rejects unavailable crypto and unsupported word counts', async () => {
  await assert.rejects(createRecoveryPhrase(null), /Криптографический генератор недоступен/);
  await assert.rejects(createRecoveryPhrase(deterministicCrypto(), 18), /12 или 24 слова/);
});
