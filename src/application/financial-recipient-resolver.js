import { normalizeUsername, validateUsername } from "../domain/username.js";
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
class FinancialRecipientResolver {
  profileRepository;
  constructor({ profileRepository }) {
    if (!profileRepository || typeof profileRepository.getByUsername !== "function") {
      throw new TypeError("A profile repository with username lookup is required.");
    }
    this.profileRepository = profileRepository;
  }
  async resolve(rawInput) {
    const input = String(rawInput ?? "").trim();
    if (!input) throw new TypeError("\u0423\u043A\u0430\u0436\u0438\u0442\u0435 username \u0438\u043B\u0438 UUID \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F.");
    if (UUID_PATTERN.test(input)) {
      return Object.freeze({ userId: input.toLowerCase(), username: null, displayName: input });
    }
    const validation = validateUsername(input);
    if (!validation.ok) throw new TypeError(validation.error);
    const lookup = await this.profileRepository.getByUsername(validation.username);
    if (!lookup?.ok) {
      throw lookup?.error || new Error("\u041D\u0435 \u0443\u0434\u0430\u043B\u043E\u0441\u044C \u043D\u0430\u0439\u0442\u0438 \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F.");
    }
    const profile = lookup.value;
    if (!profile) throw new Error("\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F \u043D\u0435 \u043D\u0430\u0439\u0434\u0435\u043D.");
    const userId = String(profile?.id ?? "");
    if (!UUID_PATTERN.test(userId)) throw new Error("\u041F\u0440\u043E\u0444\u0438\u043B\u044C \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F \u0432\u0435\u0440\u043D\u0443\u043B \u043D\u0435\u043A\u043E\u0440\u0440\u0435\u043A\u0442\u043D\u044B\u0439 UUID.");
    if (normalizeUsername(profile?.username) !== validation.username) {
      throw new Error("Username \u0438\u0437\u043C\u0435\u043D\u0438\u043B\u0441\u044F \u0432\u043E \u0432\u0440\u0435\u043C\u044F \u043F\u043E\u0438\u0441\u043A\u0430. \u041F\u043E\u0432\u0442\u043E\u0440\u0438\u0442\u0435 \u043F\u043E\u0438\u0441\u043A \u043F\u043E\u043B\u0443\u0447\u0430\u0442\u0435\u043B\u044F.");
    }
    return Object.freeze({
      userId: userId.toLowerCase(),
      username: validation.username,
      displayName: String(profile.display_name || "@" + validation.username).slice(0, 120)
    });
  }
}
export {
  FinancialRecipientResolver
};
