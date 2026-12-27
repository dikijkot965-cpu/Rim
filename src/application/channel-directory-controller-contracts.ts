export type ChannelScope = 'all' | 'subscribed';

export interface ChannelDirectoryUser {
  readonly id: string | number;
}

export interface ChannelDirectoryRecord {
  readonly id: string | number;
  readonly title?: string | null;
  readonly username?: string | null;
  readonly description?: string | null;
  readonly is_public?: boolean;
  readonly avatar_url?: string | null;
  readonly catalog_category?: string | null;
  readonly created_at?: string | number | Date | null;
}

export interface ChannelDirectoryData {
  readonly channels: readonly ChannelDirectoryRecord[];
  readonly subscribedChannelIds: readonly (string | number)[] | ReadonlySet<string | number>;
}

export type ChannelDirectoryResult =
  | Readonly<{ ok: true; value: ChannelDirectoryData }>
  | Readonly<{ ok: false; error: Error }>;

export interface ChannelDirectoryRepository {
  getDirectory(userId: string | number): Promise<ChannelDirectoryResult>;
}

export interface ChannelDirectoryWindow {
  openChannel?: (channelId: string) => void;
  rimJoinChannel?: (channelId: string) => void;
}

export interface ChannelDirectoryLogger {
  warn?: (event: string, context?: Record<string, unknown>) => void;
}

export interface ChannelDirectoryControllerOptions {
  readonly repository?: ChannelDirectoryRepository;
  readonly getUser?: () => ChannelDirectoryUser | null | undefined;
  readonly documentRef?: Document | null;
  readonly windowRef?: Window | ChannelDirectoryWindow | null;
  readonly logger?: ChannelDirectoryLogger | null;
}
