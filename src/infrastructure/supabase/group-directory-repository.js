import { Err, Ok } from '../../core/result.js';

const DEFAULT_GROUP_DIRECTORY_LIMIT = 100;

/**
 * Read-only public group catalogue.
 * RLS is the authorization boundary; the adapter additionally fails closed
 * when a returned row is marked private, secret, or pending/required E2E.
 */
export class GroupDirectoryRepository {
  constructor(client, { limit = DEFAULT_GROUP_DIRECTORY_LIMIT } = {}) {
    this.client = client;
    const parsed = Number(limit);
    this.limit = Number.isFinite(parsed)
      ? Math.min(200, Math.max(1, Math.trunc(parsed)))
      : DEFAULT_GROUP_DIRECTORY_LIMIT;
  }

  async getDirectory(userId) {
    if (!userId) return Err(new Error('Для каталога групп требуется вход в РИМ.'));

    try {
      const groupResult = await this.client
        .from('conversations')
        .select('id,title,description,type,is_private,is_secret,e2e_mode,avatar_path,created_at')
        .eq('type', 'group')
        .eq('is_private', false)
        .eq('is_secret', false)
        .not('e2e_mode', 'in', '(pending,required)')
        .order('created_at', { ascending: false })
        .limit(this.limit);

      if (groupResult.error) return Err(groupResult.error);

      const groups = (Array.isArray(groupResult.data) ? groupResult.data : [])
        .filter(group =>
          group?.type === 'group' &&
          group.is_private === false &&
          group.is_secret === false &&
          !['pending', 'required'].includes(String(group.e2e_mode || 'off'))
        );
      const ids = [...new Set(groups.map(group => String(group.id)).filter(Boolean))];

      let joinedGroupIds = [];
      if (ids.length) {
        const membershipResult = await this.client
          .from('conversation_members')
          .select('conversation_id')
          .eq('user_id', userId)
          .in('conversation_id', ids);
        if (membershipResult.error) return Err(membershipResult.error);
        joinedGroupIds = [...new Set((membershipResult.data || [])
          .map(row => row?.conversation_id)
          .filter(Boolean)
          .map(String))];
      }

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
        joinedGroupIds
      });
    } catch (error) {
      return Err(error instanceof Error ? error : new Error(String(error || 'Не удалось загрузить каталог групп.')));
    }
  }
}
