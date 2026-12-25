export type Result<T, E = Error> =
  | Readonly<{ ok: true; value: T }>
  | Readonly<{ ok: false; error: E }>;

export function Ok<T>(value: T): Readonly<{ ok: true; value: T }>;
export function Err<E>(error: E): Readonly<{ ok: false; error: E }>;
export function fromSupabase<T, E>(response: { readonly data: T | null; readonly error: E | null }): Result<T, E>;
