const localDateKey = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, "0"),
  String(date.getDate()).padStart(2, "0")
].join("-");
const nonNegativeFiniteNumber = (value) => {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
};
function summarizeMusic(tracks, now = /* @__PURE__ */ new Date()) {
  const today = localDateKey(now);
  const weekStart = new Date(now);
  weekStart.setHours(0, 0, 0, 0);
  weekStart.setDate(weekStart.getDate() - 6);
  const weekKey = localDateKey(weekStart);
  const daily = /* @__PURE__ */ new Map();
  const artists = /* @__PURE__ */ new Map();
  const totals = tracks.reduce((acc, track) => {
    const plays = nonNegativeFiniteNumber(track.plays);
    const completedPlays = nonNegativeFiniteNumber(track.completedPlays);
    const listenedSeconds = nonNegativeFiniteNumber(track.listenedSeconds);
    const dailyPlays = track.dailyPlays && typeof track.dailyPlays === "object" ? track.dailyPlays : {};
    acc.starts += plays;
    acc.completed += completedPlays;
    acc.listenedSeconds += listenedSeconds;
    acc.totalBytes += nonNegativeFiniteNumber(track.size);
    acc.today += nonNegativeFiniteNumber(dailyPlays[today]);
    const artist = String(track.artist || "\u041D\u0435\u0438\u0437\u0432\u0435\u0441\u0442\u043D\u044B\u0439 \u0438\u0441\u043F\u043E\u043B\u043D\u0438\u0442\u0435\u043B\u044C");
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
    return Object.freeze({ date: key, label: new Intl.DateTimeFormat("ru-RU", { weekday: "short" }).format(date), plays: daily.get(key) || 0 });
  });
  const topTracks = [...tracks].sort((a, b) => (Number(b.plays) || 0) - (Number(a.plays) || 0)).slice(0, 5);
  const topArtists = [...artists.entries()].map(([artist, plays]) => ({ artist, plays })).sort((a, b) => b.plays - a.plays).slice(0, 5);
  const result = {
    ...totals,
    trackCount: tracks.length,
    downloadedTrackCount: tracks.filter((track) => !!track.blob || !!track.remotePath).length,
    catalogTrackCount: tracks.filter((track) => track.sourceType === "catalog-link").length,
    artistCount: artists.size,
    favoriteCount: tracks.filter((track) => track.favorite).length,
    completionRate: totals.starts ? Math.min(100, Math.round(totals.completed / totals.starts * 100)) : 0,
    averageListenSeconds: totals.starts ? Math.round(totals.listenedSeconds / totals.starts) : 0,
    dailyLast7,
    topTracks,
    topArtists
  };
  return Object.freeze(result);
}
function formatListeningTime(seconds) {
  const safe = nonNegativeFiniteNumber(seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor(safe % 3600 / 60);
  return `${hours} \u0447 ${minutes} \u043C\u0438\u043D`;
}
function formatBytes(bytes) {
  const value = nonNegativeFiniteNumber(bytes);
  if (value < 1024) return `${Math.round(value)} \u0411`;
  if (value < 1024 ** 2) return `${(value / 1024).toFixed(1)} \u041A\u0411`;
  if (value < 1024 ** 3) return `${(value / 1024 ** 2).toFixed(1)} \u041C\u0411`;
  return `${(value / 1024 ** 3).toFixed(2)} \u0413\u0411`;
}
export {
  formatBytes,
  formatListeningTime,
  summarizeMusic
};
