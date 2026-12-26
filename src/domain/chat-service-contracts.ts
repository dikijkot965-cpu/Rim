import type { Result } from '../core/result.js';
export interface ChatServiceUser { readonly id: string; }
export interface ChatServiceProfile {
  id: string; username?: string | null; display_name?: string | null; bio?: string | null;
  avatar_url?: string | null; avatar_path?: string | null; show_online?: boolean | null;
}
export interface ChatServiceError { readonly message?: string; readonly code?: string; }
export interface ChatServiceQuery<T> {
  select(columns: string): ChatServiceQuery<T>;
  eq(column: string, value: unknown): ChatServiceQuery<T>;
  maybeSingle(): Promise<{ readonly data: T | null; readonly error: ChatServiceError | null }>;
}
export interface ChatServiceClient {
  from(table: string): ChatServiceQuery<ChatServiceProfile>;
  rpc(name: string, args: Record<string, unknown>): Promise<{ readonly data: unknown; readonly error: ChatServiceError | null }>;
  storage?: { from(bucket: string): { createSignedUrl(path: string, expiresIn: number): Promise<{ readonly data: { readonly signedUrl?: string | null } | null; readonly error?: ChatServiceError | null }> } };
}
export interface ChatServiceLogger { warn?: (event: string, details?: Record<string, unknown>) => void; }
export type ChatServiceResult<T> = Result<T, unknown>;
