const cleanFilename = value => String(value || 'audio')
  .replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, '_')
  .slice(0, 120) || 'audio';

export class MusicMediaConverter {
  constructor({ fetchImpl = null, endpoint = null, enabled = null, logger = null } = {}) {
    const selectedFetch = fetchImpl || globalThis.fetch;
    if (typeof selectedFetch !== 'function') throw new TypeError('Fetch API is unavailable.');
    this.fetchImpl = selectedFetch === globalThis.fetch ? selectedFetch.bind(globalThis) : selectedFetch;
    const configured = endpoint || globalThis.RIM_MUSIC_CONFIG?.mediaConversionApiBase || globalThis.RIM_MUSIC_CONFIG?.youtubeMusicApiBase || null;
    this.enabled = Boolean(configured) && (enabled ?? globalThis.RIM_MUSIC_CONFIG?.mediaConversionEnabled === true);
    const base = new URL(String(configured || '/api/music'), globalThis.location?.origin || 'https://rim.invalid');
    if (base.protocol !== 'https:' && base.hostname !== 'localhost' && base.hostname !== '127.0.0.1') {
      throw new TypeError('Music conversion API endpoint must use HTTPS.');
    }
    this.endpoint = base.href.replace(/\/+$/, '');
    this.logger = logger;
  }

  async convert(file, { signal } = {}) {
    if (!this.enabled) throw new Error('Конвертация не включена в настройках музыкального сервиса.');
    if (!file || typeof file.size !== 'number' || file.size <= 0) throw new TypeError('Выберите непустой аудиофайл.');
    if (file.size > 25 * 1024 * 1024) throw new RangeError('Размер аудиофайла не должен превышать 25 МиБ.');
    const form = new FormData();
    form.append('file', file, cleanFilename(file.name));
    const response = await this.fetchImpl(this.endpoint + '/v1/convert', {
      method: 'POST',
      body: form,
      credentials: 'omit',
      redirect: 'follow',
      signal
    });
    if (!response?.ok) {
      let detail = '';
      try { detail = (await response.json())?.detail || ''; } catch { /* provider may return non-JSON */ }
      this.logger?.warn?.('music.convert.http_error', { status: Number(response?.status) || 0 });
      throw new Error(detail || 'Сервис не смог преобразовать аудиофайл.');
    }
    const blob = await response.blob();
    if (!blob || blob.size <= 0 || blob.size > 64 * 1024 * 1024) {
      throw new Error('Сервис вернул пустой или слишком большой MP3-файл.');
    }
    return new Blob([blob], { type: 'audio/mpeg' });
  }
}
