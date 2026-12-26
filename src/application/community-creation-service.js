import { Err } from '../core/result.js';
import { validateUsername } from '../domain/username.js';
import { normalizeChannelHandle } from '../domain/channel.js';
const KINDS = new Set(['group', 'channel']);
const VISIBILITIES = new Set(['public', 'private', 'secret']);
export class CommunityCreationService {
  constructor({ groupCommands, channelCommands } = {}) { this.groupCommands = groupCommands; this.channelCommands = channelCommands; }
  async create({ kind, visibility = 'private', title, description = '', username = null, memberUsernames = [], avatarFile = null } = {}) {
    if (typeof kind !== 'string' || !KINDS.has(kind)) return Err(new Error('Выберите: группа или канал.'));
    if (!VISIBILITIES.has(visibility)) return Err(new Error('Выберите публичный, частный или секретный доступ.'));
    if (kind === 'group') {
      if (!this.groupCommands?.create) return Err(new Error('Сервис создания групп не подключён.'));
      const supplied = (Array.isArray(memberUsernames) ? memberUsernames : []).map(value => String(value ?? '').trim()).filter(Boolean);
      const parsed = supplied.map(validateUsername);
      if (parsed.some(item => !item.ok)) return Err(new Error('Username участников: 3–24 символа, латиница, цифры и _.'));
      const names = [...new Set(parsed.map(item => item.username))];
      if (names.length > 49) return Err(new Error('Максимум 49 приглашённых пользователей.'));
      return this.groupCommands.create({ title, memberUsernames: names, isPublic: visibility === 'public', isSecret: visibility === 'secret', avatarFile });
    }
    if (!this.channelCommands?.create) return Err(new Error('Сервис создания каналов не подключён.'));
    let normalizedUsername = null;
    if (username != null && String(username).trim()) {
      // Channel handles use the channel domain's 3–32 character contract.
      // Group invite usernames intentionally retain their separate 3–24 rule.
      const parsed = normalizeChannelHandle(username);
      if (!parsed.ok) return Err(new Error('Адрес канала: ' + parsed.error));
      normalizedUsername = parsed.value;
    }
    return this.channelCommands.create({ title, description, username: normalizedUsername, isPublic: visibility === 'public', isSecret: visibility === 'secret', avatarFile });
  }
}
