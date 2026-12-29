import {
  ChannelDirectoryController as RuntimeChannelDirectoryController,
  normalizeChannelScope,
  renderChannelDirectoryRows
} from './channel-directory-controller-runtime.ts';
import type {
  ChannelDirectoryControllerOptions,
  ChannelDirectoryRecord,
  ChannelScope
} from './channel-directory-controller-contracts.ts';

export type {
  ChannelDirectoryControllerOptions,
  ChannelDirectoryData,
  ChannelDirectoryLogger,
  ChannelDirectoryRecord,
  ChannelDirectoryRepository,
  ChannelDirectoryResult,
  ChannelDirectoryUser,
  ChannelDirectoryWindow,
  ChannelScope
} from './channel-directory-controller-contracts.ts';

export { normalizeChannelScope, renderChannelDirectoryRows };

export interface ChannelDirectoryController extends RuntimeChannelDirectoryController {
  getList(): HTMLElement | null;
  ensureFilterControl(): HTMLSelectElement | null;
  render(): void;
  bindList(list: HTMLElement | null): void;
  setScope(scope: unknown): Promise<ChannelDirectoryRecord[]>;
  load(): Promise<ChannelDirectoryRecord[]>;
  invalidate(): void;
  dispose(): void;
}

export class ChannelDirectoryController extends RuntimeChannelDirectoryController {
  constructor(options: ChannelDirectoryControllerOptions = {}) {
    super(options);
  }
}
