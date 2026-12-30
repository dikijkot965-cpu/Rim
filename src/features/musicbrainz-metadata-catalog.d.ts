export interface MusicBrainzRecording {
  id: string;
  title?: string;
  artist?: string;
  provider?: string;
  source?: string;
  [key: string]: unknown;
}
export class MusicBrainzMetadataCatalog {
  constructor(options?: { logger?: unknown });
  search(query: string, options?: { limit?: number; offset?: number; signal?: AbortSignal }): Promise<MusicBrainzRecording[]>;
  bestMatch(track: MusicBrainzRecording, recordings: MusicBrainzRecording[]): MusicBrainzRecording | null;
}
