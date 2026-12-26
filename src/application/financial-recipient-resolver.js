import { normalizeUsername, validateUsername } from '../domain/username.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Resolve a user-facing handle exactly once, then carry the immutable auth UUID
 * through confirmation and settlement. A username change cannot redirect a
 * transfer after this resolver has returned.
 */
export class FinancialRecipientResolver {
  constructor({ profileRepository } = {}) {
    if (!profileRepository || typeof profileRepository.getByUsername !== 'function') {
      throw new TypeError('A profile repository with username lookup is required.');
    }
    this.profileRepository = profileRepository;
  }

  async resolve(rawInput) {
    const input = String(rawInput ?? '').trim();
    if (!input) throw new TypeError('Укажите username или UUID получателя.');

    if (UUID_PATTERN.test(input)) {
      return Object.freeze({ userId: input.toLowerCase(), username: null, displayName: input });
    }

    const validation = validateUsername(input);
    if (!validation.ok) throw new TypeError(validation.error);
    const lookup = await this.profileRepository.getByUsername(validation.username);
    if (!lookup?.ok) throw lookup?.error || new Error('Не удалось найти получателя.');
    const profile = lookup.value;
    if (!profile) throw new Error('Профиль получателя не найден.');
    const userId = String(profile?.id ?? '');
    if (!UUID_PATTERN.test(userId)) throw new Error('Профиль получателя вернул некорректный UUID.');
    if (normalizeUsername(profile.username) !== validation.username) {
      throw new Error('Username изменился во время поиска. Повторите поиск получателя.');
    }

    return Object.freeze({
      userId: userId.toLowerCase(),
      username: validation.username,
      displayName: String(profile.display_name || ('@' + validation.username)).slice(0, 120)
    });
  }
}
