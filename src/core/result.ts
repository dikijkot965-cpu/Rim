/**
 * Small immutable Result contract shared by domain, application and
 * infrastructure boundaries. Errors are preserved as supplied; callers
 * decide where to normalize or present them.
 */
export interface ResultSuccess<T> {
  readonly ok: true;
  readonly value: T;
}

export interface ResultFailure<E> {
  readonly ok: false;
  readonly error: E;
}

export type Result<T, E = unknown> = ResultSuccess<T> | ResultFailure<E>;

export interface SupabaseResponse<T, E = unknown> {
  readonly data: T | null;
  readonly error: E | null;
}

export const Ok = <T>(value: T): ResultSuccess<T> =>
  Object.freeze({ ok: true, value });

export const Err = <E = unknown>(error: E): ResultFailure<E> =>
  Object.freeze({ ok: false, error });

export const fromSupabase = <T, E = unknown>(
  { data, error }: SupabaseResponse<T, E>
): Result<T | null, E> => error ? Err(error) : Ok(data);
