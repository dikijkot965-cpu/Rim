import {
  RECOVERY_WORDS,
  RECOVERY_WORDS_12,
  createRecoveryPhrase,
  normalizeRecoveryPhrase,
  validateRecoveryPhrase
} from '../../src/domain/recovery-phrase.ts';

const words: readonly string[] = RECOVERY_WORDS;
const words12: readonly string[] = RECOVERY_WORDS_12;
const phrase24: Promise<string> = createRecoveryPhrase(globalThis.crypto, 24);
const phrase12: Promise<string> = createRecoveryPhrase(globalThis.crypto, 12);
const validation: Promise<boolean> = validateRecoveryPhrase('amber anchor', globalThis.crypto);
const normalized: string = normalizeRecoveryPhrase({ toString: () => ' AMBER  ANCHOR ' });

// @ts-expect-error only the two supported recovery formats are accepted by TypeScript callers
createRecoveryPhrase(globalThis.crypto, 18);

void [words, words12, phrase24, phrase12, validation, normalized];
