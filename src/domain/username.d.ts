export type UsernameValidation = Readonly<{ ok: true; username: string }> | Readonly<{ ok: false; error: string }>;
export function validateUsername(raw: unknown): UsernameValidation;
export function normalizeUsername(raw: unknown): string;
