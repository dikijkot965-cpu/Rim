export interface AudiusTrack {
  id: string;
  provider?: string;
  source?: string;
  [key: string]: unknown;
}
export class AudiusCatalog {
  constructor(options?: { logger?: unknown });
  streamUrl(track: AudiusTrack): string | null;
  downloadUrl(track: AudiusTrack): string | null;
}
