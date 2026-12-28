import {
  validateMusicFile,
  validateMusicTitle,
  validateMusicUpload,
  type MusicFileLike,
  type MusicUploadValidation
} from '../../src/domain/music-track.ts';
import {
  formatBytes,
  formatListeningTime,
  summarizeMusic,
  type MusicStatistics,
  type MusicStatisticsTrack
} from '../../src/domain/music-statistics.ts';

const browserFile: File = new File(['audio'], 'track.mp3', { type: 'audio/mpeg' });
const fileLike: MusicFileLike = browserFile;
const validTitle = validateMusicTitle('Track');
const validFile = validateMusicFile(fileLike);
const upload: MusicUploadValidation<MusicFileLike> = validateMusicUpload('Track', fileLike);
const track: MusicStatisticsTrack = {
  plays: 4,
  completedPlays: 2,
  listenedSeconds: 120,
  dailyPlays: { '2026-12-28': 2 },
  blob: browserFile,
  favorite: true
};
const statistics: MusicStatistics = summarizeMusic([track], new Date('2026-12-28T12:00:00Z'));
const bytes: string = formatBytes(2048);
const listeningTime: string = formatListeningTime(3600);

if (validTitle.ok) {
  const title: string = validTitle.title;
  void title;
} else {
  const message: string = validTitle.error;
  void message;
}
if (validFile.ok) {
  const file: MusicFileLike = validFile.file;
  void file;
} else {
  const message: string = validFile.error;
  void message;
}
void upload; void statistics; void bytes; void listeningTime;

// @ts-expect-error a rejected upload cannot expose a file payload.
const invalidUpload: MusicUploadValidation<MusicFileLike> = { ok: false, file: browserFile };
void invalidUpload;
