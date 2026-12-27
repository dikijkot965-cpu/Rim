/**
 * Small immutable Result contract shared by domain, application and
 * infrastructure boundaries. Errors are preserved as supplied; callers
 * decide where to normalize or present them.
 */
export type Result<T, E = unknown> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };

export interface SupabaseResponse<T, E = unknown> {
  readonly data: T | null;
  readonly error: E | null;
}

export const Ok = <T>(value: T): Result<T, never> =>
  Object.freeze({ ok: true, value });

export const Err = <E = unknown>(error: E): Result<never, E> =>
  Object.freeze({ ok: false, error });

export const fromSupabase = <T, E = unknown>(
  { data, error }: SupabaseResponse<T, E>
): Result<T | null, E> => error ? Err(error) : Ok(data);
