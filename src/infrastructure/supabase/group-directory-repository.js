import { Err, Ok } from '../../core/result.js';

const DEFAULT_GROUP_DIRECTORY_LIMIT = 100;

/**
 * Read-only public group catalogue.
 * The authenticated-only SECURITY DEFINER RPC is the authorization boundary;
 * the adapter additionally fails closed when a returned row carries unsafe flags.
 */
export class GroupDirectoryRepository {
  constructor(client, { limit = DEFAULT_GROUP_DIRECTORY_LIMIT } = {}) {
    this.client = client;
    const parsed = Number(limit);
    this.limit = Number.isFinite(parsed)
      ? Math.min(100, Math.max(1, Math.trunc(parsed)))
      : DEFAULT_GROUP_DIRECTORY_LIMIT;
  }

  async getDirectory(userId, { search = '', offset = 0 } = {}) {
    if (!userId) return Err(new Error('Для каталога групп требуется вход в РИМ.'));

    try {
      const normalizedOffset = Math.min(10000, Math.max(0, Math.trunc(Number(offset) || 0)));
      const result = await this.client.rpc('rim_group_directory_list', {
        p_search: String(search || '').trim().slice(0, 120),
        p_limit: this.limit,
        p_offset: normalizedOffset
      });
      if (result.error) return Err(result.error);

      const rawGroups = Array.isArray(result.data) ? result.data : [];
      const groups = rawGroups
        .filter(group =>
          group?.id &&
          group.is_private !== true &&
          group.is_secret !== true &&
          !['pending', 'required'].includes(String(group.e2e_mode || 'off'))
        );
      const joinedGroupIds = [...new Set(groups
        .filter(group => group.is_member === true)
        .map(group => String(group.id)))];

      const avatarPaths = [...new Set(groups.map(group => group.avatar_path).filter(Boolean))];
      let avatarMap = new Map();
      if (avatarPaths.length) {
        try {
          const { data, error } = await this.client.storage.from('avatars').createSignedUrls(avatarPaths, 1800);
          if (!error) {
            avatarMap = new Map((data || [])
              .filter(item => item?.path && item?.signedUrl)
              .map(item => [item.path, item.signedUrl]));
          }
        } catch { /* Optional avatar signing must not make the catalogue unavailable. */ }
      }

      return Ok({
        groups: groups.map(group => {
          const avatarUrl = avatarMap.get(group.avatar_path);
          return avatarUrl ? { ...group, avatar_url: avatarUrl } : group;
        }),
        joinedGroupIds,
        hasMore: rawGroups.length === this.limit && normalizedOffset + rawGroups.length < 10000,
        nextOffset: Math.min(10000, normalizedOffset + rawGroups.length)
      });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error || 'Не удалось загрузить каталог групп.')));
    }
  }
}
