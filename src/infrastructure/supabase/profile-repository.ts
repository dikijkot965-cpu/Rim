import { Err, Ok, type Result } from '../../core/result.js';

export interface ProfileRow {
  readonly id: string;
  readonly username?: string | null;
  readonly display_name?: string | null;
  readonly avatar_url?: string | null;
  readonly avatar_path?: string | null;
  readonly bio?: string | null;
  readonly name_color?: string | null;
  readonly cover_path?: string | null;
  readonly profile_visibility?: string | null;
  readonly show_online?: boolean | null;
}

interface DatabaseResponse<T> {
  readonly data: T | null;
  readonly error: unknown | null;
}

interface ProfileQuery<T> extends PromiseLike<DatabaseResponse<T>> {
  select(columns: string): ProfileQuery<T>;
  in(column: string, values: readonly string[]): ProfileQuery<T>;
  eq(column: string, value: string): ProfileQuery<T>;
  maybeSingle(): Promise<DatabaseResponse<T>>;
}

export interface ProfileRepositoryClient {
  from(table: 'profiles'): ProfileQuery<ProfileRow[]>;
}

/**
 * Profile reads for peer enrichment (chat list, mentions, cards).
 * The repository is read-only and never widens the selected profile projection.
 */
export class ProfileRepository {
  readonly client: ProfileRepositoryClient;

  constructor(client: ProfileRepositoryClient) {
    this.client = client;
  }

  async getByIds(ids: readonly unknown[] | null | undefined): Promise<Result<Record<string, ProfileRow>>> {
    const unique = [...new Set((ids || []).filter(Boolean).map(String))];
    if (!unique.length) return Ok({});
    try {
      const { data, error } = await this.client.from('profiles')
        .select('id,username,display_name,avatar_url,avatar_path,bio,name_color,cover_path,profile_visibility,show_online')
        .in('id', unique);
      if (error) return Err(error);
      const result: Record<string, ProfileRow> = {};
      for (const row of data || []) {
        if (row?.id != null) result[row.id] = row;
      }
      return Ok(result);
    } catch (error) {
      return Err(error);
    }
  }

  async getByUsername(username: string | null | undefined): Promise<Result<ProfileRow>> {
    const name = String(username || '').trim().replace(/^@+/, '').toLowerCase();
    if (!name) return Err(new Error('Username пуст.'));
    try {
      const { data, error } = await (this.client.from('profiles')
        .select('id,username,display_name,avatar_url,avatar_path,bio,name_color,cover_path,profile_visibility,show_online')
        .eq('username', name).maybeSingle() as unknown as Promise<DatabaseResponse<ProfileRow>>);
      if (error) return Err(error);
      if (!data) return Err(new Error('Пользователь не найден.'));
      return Ok(data as unknown as ProfileRow);
    } catch (error) {
      return Err(error);
    }
  }
}
