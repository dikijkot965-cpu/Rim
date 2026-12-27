import type {
  ChannelDirectoryControllerOptions,
  ChannelDirectoryRecord,
  ChannelScope
} from './channel-directory-controller-contracts.ts';

export declare function normalizeChannelScope(value: unknown): ChannelScope;
export declare function renderChannelDirectoryRows(
  channels: unknown,
  subscribedIds: unknown,
  scope?: unknown,
  query?: unknown,
  category?: unknown
): string;

export declare class ChannelDirectoryController {
  constructor(options?: ChannelDirectoryControllerOptions);
  scope: ChannelScope;
  query: string;
  category: string;
  channels: ChannelDirectoryRecord[];
  subscribedIds: Set<string>;
  getList(): HTMLElement | null;
  ensureFilterControl(): HTMLSelectElement | null;
  render(): void;
  bindList(list: HTMLElement | null): void;
  setScope(scope: unknown): Promise<ChannelDirectoryRecord[]>;
  load(): Promise<ChannelDirectoryRecord[]>;
  invalidate(): void;
  dispose(): void;
}
