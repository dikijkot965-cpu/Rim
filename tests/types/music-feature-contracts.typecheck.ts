import { createAndroidMusicBridge, type AndroidMusicBridgeClient } from '../../src/features/android-music-bridge.ts';
import { MusicProviderRegistry, type MusicTrack, type MusicSearchOptions } from '../../src/features/music-provider-registry.ts';
import { MusicMediaConverter, type MusicConversionFile } from '../../src/features/music-media-converter.ts';

const track: MusicTrack = { id: 'track-1', title: 'Track', provider: 'youtube-music' };
const options: MusicSearchOptions = { limit: 20, offset: 0 };
const client: AndroidMusicBridgeClient | null = createAndroidMusicBridge(null);
const converter = new MusicMediaConverter({ enabled: false });
const file = null as unknown as MusicConversionFile;
void MusicProviderRegistry;
void track;
void options;
void client;
void converter;
void file;
