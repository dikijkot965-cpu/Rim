const MUSIC_TITLE_MAX = 120;
const MUSIC_FILE_MAX_BYTES = 20 * 1024 * 1024;
const MUSIC_ALLOWED_PREFIX = "audio/";
function validateMusicTitle(raw) {
  const title = String(raw ?? "").trim();
  if (!title) return { ok: false, error: "\u0423\u043A\u0430\u0436\u0438 \u043D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u0442\u0440\u0435\u043A\u0430." };
  if (title.length > MUSIC_TITLE_MAX) {
    return { ok: false, error: `\u041D\u0430\u0437\u0432\u0430\u043D\u0438\u0435 \u043D\u0435 \u0434\u043B\u0438\u043D\u043D\u0435\u0435 ${MUSIC_TITLE_MAX} \u0441\u0438\u043C\u0432\u043E\u043B\u043E\u0432.` };
  }
  return { ok: true, title };
}
function validateMusicFile(file) {
  if (!file) return { ok: false, error: "\u0412\u044B\u0431\u0435\u0440\u0438 \u0430\u0443\u0434\u0438\u043E\u0444\u0430\u0439\u043B." };
  const type = String(file.type || "");
  const hasAudioExtension = /\.(mp3|m4a|ogg|wav|flac|aac)$/i.test(file.name || "");
  if (!type.startsWith(MUSIC_ALLOWED_PREFIX) && !hasAudioExtension) {
    return { ok: false, error: "\u041D\u0443\u0436\u0435\u043D \u0430\u0443\u0434\u0438\u043E\u0444\u0430\u0439\u043B (mp3, m4a, ogg, wav\u2026)." };
  }
  if (typeof file.size === "number" && file.size > MUSIC_FILE_MAX_BYTES) {
    return { ok: false, error: "\u041C\u0430\u043A\u0441\u0438\u043C\u0430\u043B\u044C\u043D\u044B\u0439 \u0440\u0430\u0437\u043C\u0435\u0440 \u0444\u0430\u0439\u043B\u0430 \u2014 20 \u041C\u0411." };
  }
  return { ok: true, file };
}
function validateMusicUpload(titleRaw, file) {
  const title = validateMusicTitle(titleRaw);
  if (!title.ok) return title;
  const audio = validateMusicFile(file);
  if (!audio.ok) return audio;
  return { ok: true, title: title.title, file: audio.file };
}
export {
  MUSIC_ALLOWED_PREFIX,
  MUSIC_FILE_MAX_BYTES,
  MUSIC_TITLE_MAX,
  validateMusicFile,
  validateMusicTitle,
  validateMusicUpload
};
