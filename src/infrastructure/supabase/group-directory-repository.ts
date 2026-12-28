import { Err, Ok } from '../../core/result.js';
import type { Result } from '../../core/result.js';

const DEFAULT_GROUP_DIRECTORY_LIMIT = 100;
const MAX_GROUP_DIRECTORY_OFFSET = 10_000;

export interface GroupDirectoryRpcResponse {
  readonly data: unknown;
  readonly error: unknown;
}
export interface GroupDirectoryAvatarRecord {
  readonly path?: string | null;
  readonly signedUrl?: string | null;
}
export interface GroupDirectoryAvatarBucket {
  createSignedUrls(paths: string[], expiresIn: number): PromiseLike<{
    readonly data: readonly GroupDirectoryAvatarRecord[] | null;
    readonly error: unknown;
  }>;
}
export interface GroupDirectoryStorageClient {
  from(bucket: 'avatars'): GroupDirectoryAvatarBucket;
}
export interface GroupDirectoryRpcClient {
  rpc(name: 'rim_group_directory_list', args: {
    p_search: string;
    p_limit: number;
    p_offset: number;
  }): PromiseLike<GroupDirectoryRpcResponse>;
  readonly storage?: GroupDirectoryStorageClient;
}
export interface GroupDirectoryEntry extends Record<string, unknown> {
  readonly id: string;
  readonly is_member?: boolean;
  readonly is_private?: boolean | string | number;
  readonly is_secret?: boolean | string | number;
  readonly e2e_mode?: string | null;
  readonly avatar_path?: string | null;
  readonly avatar_url?: string;
}
export interface GroupDirectoryPage {
  readonly groups: readonly GroupDirectoryEntry[];
  readonly joinedGroupIds: readonly string[];
  readonly hasMore: boolean;
  readonly nextOffset: number;
}
export interface GroupDirectoryOptions {
  readonly search?: string;
  readonly offset?: number | string;
}
export type GroupDirectoryResult = Result<GroupDirectoryPage, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function securityFlagIsTrue(value: unknown): boolean {
  if (value == null || value === false || value === 0) return false;
  if (typeof value === 'string') {
    return !['', 'false', '0', 'f', 'no', 'off'].includes(value.trim().toLowerCase());
  }
  return true;
}

/**
 * Read-only public group catalogue.
 * The authenticated-only SECURITY DEFINER RPC is the authorization boundary;
 * the adapter additionally fails closed when a returned row carries unsafe flags.
 */
export class GroupDirectoryRepository {
  private readonly client: GroupDirectoryRpcClient | undefined;
  readonly limit: number;

  constructor(client: GroupDirectoryRpcClient | undefined = undefined, { limit = DEFAULT_GROUP_DIRECTORY_LIMIT }: { readonly limit?: number } = {}) {
    this.client = client;
    const parsed = Number(limit);
    this.limit = Number.isFinite(parsed)
      ? Math.min(DEFAULT_GROUP_DIRECTORY_LIMIT, Math.max(1, Math.trunc(parsed)))
      : DEFAULT_GROUP_DIRECTORY_LIMIT;
  }

  async getDirectory(userId: string, { search = '', offset = 0 }: GroupDirectoryOptions = {}): Promise<GroupDirectoryResult> {
    if (!String(userId ?? '').trim()) return Err(new Error('Для каталога групп требуется вход в РИМ.'));

    try {
      if (!this.client || typeof this.client.rpc !== 'function') throw new Error('Group directory RPC client is unavailable.');
      const normalizedOffset = Math.min(MAX_GROUP_DIRECTORY_OFFSET, Math.max(0, Math.trunc(Number(offset) || 0)));
      const result = await this.client.rpc('rim_group_directory_list', {
        p_search: String(search || '').trim().slice(0, 120),
        p_limit: this.limit,
        p_offset: normalizedOffset
      });
      if (result.error) return Err(result.error);

      const rawGroups = Array.isArray(result.data) ? result.data : [];
      const groups = rawGroups.filter((group): group is GroupDirectoryEntry =>
        isRecord(group)
        && typeof group.id === 'string'
        && Boolean(group.id.trim())
        && !securityFlagIsTrue(group.is_private)
        && !securityFlagIsTrue(group.is_secret)
        && !['pending', 'required'].includes(String(group.e2e_mode || 'off').trim().toLowerCase())
      );
      const joinedGroupIds = [...new Set(groups
        .filter(group => group.is_member === true)
        .map(group => group.id))];

      const avatarPaths = [...new Set(groups
        .map(group => group.avatar_path)
        .filter((path): path is string => typeof path === 'string' && Boolean(path.trim())))];
      const avatarMap = new Map<string, string>();
      if (avatarPaths.length && this.client.storage) {
        try {
          const { data, error } = await this.client.storage.from('avatars').createSignedUrls(avatarPaths, 1800);
          if (!error && Array.isArray(data)) {
            for (const item of data) {
              if (typeof item?.path === 'string' && typeof item.signedUrl === 'string' && item.signedUrl) {
                avatarMap.set(item.path, item.signedUrl);
              }
            }
          }
        } catch { /* Optional avatar signing must not make the catalogue unavailable. */ }
      }

      return Ok({
        groups: groups.map(group => {
          const avatarUrl = group.avatar_path ? avatarMap.get(group.avatar_path) : undefined;
          return avatarUrl ? { ...group, avatar_url: avatarUrl } : group;
        }),
        joinedGroupIds,
        hasMore: rawGroups.length === this.limit && normalizedOffset + rawGroups.length < MAX_GROUP_DIRECTORY_OFFSET,
        nextOffset: Math.min(MAX_GROUP_DIRECTORY_OFFSET, normalizedOffset + rawGroups.length)
      });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error || 'Не удалось загрузить каталог групп.')));
    }
  }
}
