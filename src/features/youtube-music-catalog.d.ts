export interface YouTubeMusicTrack {
  id: string;
  title?: string;
  artist?: string;
  provider?: string;
  source?: string;
  [key: string]: unknown;
}
export class YouTubeMusicCatalog {
  constructor(options?: { logger?: unknown });
  search(query: string, options?: { limit?: number; offset?: number; signal?: AbortSignal }): Promise<YouTubeMusicTrack[]>;
}
