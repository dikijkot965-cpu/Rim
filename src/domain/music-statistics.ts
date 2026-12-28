export interface MusicStatisticsTrack {
  readonly plays?: unknown;
  readonly completedPlays?: unknown;
  readonly listenedSeconds?: unknown;
  readonly size?: unknown;
  readonly dailyPlays?: Readonly<Record<string, unknown>> | null;
  readonly artist?: unknown;
  readonly blob?: unknown;
  readonly remotePath?: unknown;
  readonly sourceType?: unknown;
  readonly favorite?: unknown;
  readonly [key: string]: unknown;
}

export interface MusicDailySummary {
  readonly date: string;
  readonly label: string;
  readonly plays: number;
}

export interface MusicArtistSummary {
  readonly artist: string;
  readonly plays: number;
}

export interface MusicStatisticsTotals {
  starts: number;
  completed: number;
  listenedSeconds: number;
  totalBytes: number;
  today: number;
  week: number;
}

export interface MusicStatistics extends MusicStatisticsTotals {
  readonly trackCount: number;
  readonly downloadedTrackCount: number;
  readonly catalogTrackCount: number;
  readonly artistCount: number;
  readonly favoriteCount: number;
  readonly completionRate: number;
  readonly averageListenSeconds: number;
  readonly dailyLast7: readonly MusicDailySummary[];
  readonly topTracks: readonly MusicStatisticsTrack[];
  readonly topArtists: readonly MusicArtistSummary[];
}

const localDateKey = (date: Date): string => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');

const nonNegativeFiniteNumber = (value: unknown): number => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
};

export function summarizeMusic(
  tracks: readonly MusicStatisticsTrack[],
  now: Date = new Date()
): MusicStatistics {
  const today = localDateKey(now);
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);
  const weekKey = localDateKey(weekStart);
  const daily = new Map<string, number>();
  const artists = new Map<string, number>();
  const totals = tracks.reduce<MusicStatisticsTotals>((acc, track) => {
    const plays = nonNegativeFiniteNumber(track.plays);
    const completedPlays = nonNegativeFiniteNumber(track.completedPlays);
    const listenedSeconds = nonNegativeFiniteNumber(track.listenedSeconds);
    const dailyPlays: Readonly<Record<string, unknown>> =
      track.dailyPlays && typeof track.dailyPlays === 'object' ? track.dailyPlays : {};
    acc.starts += plays;
    acc.completed += completedPlays;
    acc.listenedSeconds += listenedSeconds;
    acc.totalBytes += nonNegativeFiniteNumber(track.size);
    acc.today += nonNegativeFiniteNumber(dailyPlays[today]);
    const artist = String(track.artist || 'Неизвестный исполнитель');
    artists.set(artist, (artists.get(artist) || 0) + plays);
    for (const [day, countValue] of Object.entries(dailyPlays)) {
      const count = Number(countValue);
      if (!Number.isFinite(count) || count < 0 || day < weekKey || day > today) continue;
      daily.set(day, (daily.get(day) || 0) + count);
      acc.week += count;
    }
    return acc;
  }, { starts: 0, completed: 0, listenedSeconds: 0, totalBytes: 0, today: 0, week: 0 });

  const dailyLast7 = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(weekStart);
    date.setDate(weekStart.getDate() + index);
    const key = localDateKey(date);
    return Object.freeze({ date: key, label: new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(date), plays: daily.get(key) || 0 });
  });
  const topTracks = [...tracks].sort((a, b) => (Number(b.plays) || 0) - (Number(a.plays) || 0)).slice(0, 5);
  const topArtists = [...artists.entries()].map(([artist, plays]) => ({ artist, plays })).sort((a, b) => b.plays - a.plays).slice(0, 5);
  const result: MusicStatistics = {
    ...totals,
    trackCount: tracks.length,
    downloadedTrackCount: tracks.filter(track => !!track.blob || !!track.remotePath).length,
    catalogTrackCount: tracks.filter(track => track.sourceType === 'catalog-link').length,
    artistCount: artists.size,
    favoriteCount: tracks.filter(track => track.favorite).length,
    completionRate: totals.starts ? Math.min(100, Math.round((totals.completed / totals.starts) * 100)) : 0,
    averageListenSeconds: totals.starts ? Math.round(totals.listenedSeconds / totals.starts) : 0,
    dailyLast7,
    topTracks,
    topArtists
  };
  return Object.freeze(result);
}

export function formatListeningTime(seconds: unknown): string {
  const safe = nonNegativeFiniteNumber(seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  return `${hours} ч ${minutes} мин`;
}

export function formatBytes(bytes: unknown): string {
  const value = nonNegativeFiniteNumber(bytes);
  if (value < 1024) return `${Math.round(value)} Б`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} КБ`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} МБ`;
  return `${(value / 1024 ** 3).toFixed(2)} ГБ`;
}
