import { Err } from '../core/result.js';
import { validateUsername } from '../domain/username.js';
import { normalizeChannelHandle } from '../domain/channel.ts';

export type CommunityKind = 'group' | 'channel';
export type CommunityVisibility = 'public' | 'private' | 'secret';
export interface CommunityCreationOptions {
  readonly kind?: CommunityKind | string;
  readonly visibility?: CommunityVisibility | string;
  readonly title?: string;
  readonly description?: string;
  readonly username?: string | null;
  readonly memberUsernames?: readonly unknown[];
  readonly avatarFile?: File | null;
}
export interface GroupCreationCommand {
  create(options: {
    title?: string;
    memberUsernames: string[];
    isPublic: boolean;
    isSecret: boolean;
    avatarFile: File | null;
  }): Promise<unknown>;
}
export interface ChannelCreationCommand {
  create(options: {
    title?: string;
    description: string;
    username: string | null;
    isPublic: boolean;
    isSecret: boolean;
    avatarFile: File | null;
  }): Promise<unknown>;
}
export interface CommunityCreationServiceOptions {
  readonly groupCommands?: GroupCreationCommand | null;
  readonly channelCommands?: ChannelCreationCommand | null;
}

const KINDS = new Set<string>(['group', 'channel']);
const VISIBILITIES = new Set<string>(['public', 'private', 'secret']);

export class CommunityCreationService {
  private readonly groupCommands?: GroupCreationCommand | null;
  private readonly channelCommands?: ChannelCreationCommand | null;

  constructor({ groupCommands, channelCommands }: CommunityCreationServiceOptions = {}) {
    this.groupCommands = groupCommands;
    this.channelCommands = channelCommands;
  }

  async create({
    kind,
    visibility = 'private',
    title,
    description = '',
    username = null,
    memberUsernames = [],
    avatarFile = null
  }: CommunityCreationOptions = {}): Promise<unknown> {
    if (typeof kind !== 'string' || !KINDS.has(kind)) return Err(new Error('Выберите: группа или канал.'));
    if (!VISIBILITIES.has(visibility)) return Err(new Error('Выберите публичный, частный или секретный доступ.'));
    if (kind === 'group') {
      if (!this.groupCommands?.create) return Err(new Error('Сервис создания групп не подключён.'));
      const supplied = (Array.isArray(memberUsernames) ? memberUsernames : [])
        .map(value => String(value ?? '').trim()).filter(Boolean);
      const parsed = supplied.map(value => validateUsername(value) as { ok: boolean; username: string });
      if (parsed.some(item => !item.ok)) {
        return Err(new Error('Username участников: 3–24 символа, латиница, цифры и _.'));
      }
      const names = [...new Set(parsed.map(item => item.username))];
      if (names.length > 49) return Err(new Error('Максимум 49 приглашённых пользователей.'));
      return this.groupCommands.create({
        title,
        memberUsernames: names,
        isPublic: visibility === 'public',
        isSecret: visibility === 'secret',
        avatarFile
      });
    }
    if (!this.channelCommands?.create) return Err(new Error('Сервис создания каналов не подключён.'));
    let normalizedUsername: string | null = null;
    if (username != null && String(username).trim()) {
      const parsed = normalizeChannelHandle(username);
      if (!parsed.ok) return Err(new Error('Адрес канала: ' + parsed.error));
      normalizedUsername = parsed.value;
    }
    return this.channelCommands.create({
      title,
      description,
      username: normalizedUsername,
      isPublic: visibility === 'public',
      isSecret: visibility === 'secret',
      avatarFile
    });
  }
}
