const cleanFilename = (value) => String(value || "audio").replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, "_").slice(0, 120) || "audio";
class MusicMediaConverter {
  constructor({ fetchImpl = null, endpoint = null, enabled = null, logger = null } = {}) {
    const selectedFetch = fetchImpl || globalThis.fetch;
    if (typeof selectedFetch !== "function") throw new TypeError("Fetch API is unavailable.");
    this.fetchImpl = selectedFetch === globalThis.fetch ? selectedFetch.bind(globalThis) : selectedFetch;
    const configured = endpoint || globalThis.RIM_MUSIC_CONFIG?.mediaConversionApiBase || globalThis.RIM_MUSIC_CONFIG?.youtubeMusicApiBase || null;
    this.enabled = Boolean(configured) && (enabled ?? globalThis.RIM_MUSIC_CONFIG?.mediaConversionEnabled === true);
    const base = new URL(String(configured || "/api/music"), globalThis.location?.origin || "https://rim.invalid");
    if (base.protocol !== "https:" && base.hostname !== "localhost" && base.hostname !== "127.0.0.1") {
      throw new TypeError("Music conversion API endpoint must use HTTPS.");
    }
    this.endpoint = base.href.replace(/\/+$/, "");
    this.logger = logger;
  }
  async convert(file, { signal } = {}) {
    if (!this.enabled) throw new Error("\u041A\u043E\u043D\u0432\u0435\u0440\u0442\u0430\u0446\u0438\u044F \u043D\u0435 \u0432\u043A\u043B\u044E\u0447\u0435\u043D\u0430 \u0432 \u043D\u0430\u0441\u0442\u0440\u043E\u0439\u043A\u0430\u0445 \u043C\u0443\u0437\u044B\u043A\u0430\u043B\u044C\u043D\u043E\u0433\u043E \u0441\u0435\u0440\u0432\u0438\u0441\u0430.");
    if (!file || typeof file.size !== "number" || file.size <= 0) throw new TypeError("\u0412\u044B\u0431\u0435\u0440\u0438\u0442\u0435 \u043D\u0435\u043F\u0443\u0441\u0442\u043E\u0439 \u0430\u0443\u0434\u0438\u043E\u0444\u0430\u0439\u043B.");
    if (file.size > 25 * 1024 * 1024) throw new RangeError("\u0420\u0430\u0437\u043C\u0435\u0440 \u0430\u0443\u0434\u0438\u043E\u0444\u0430\u0439\u043B\u0430 \u043D\u0435 \u0434\u043E\u043B\u0436\u0435\u043D \u043F\u0440\u0435\u0432\u044B\u0448\u0430\u0442\u044C 25 \u041C\u0438\u0411.");
    const form = new FormData();
    form.append("file", file, cleanFilename(file.name));
    const response = await this.fetchImpl(this.endpoint + "/v1/convert", {
      method: "POST",
      body: form,
      credentials: "omit",
      redirect: "follow",
      signal
    });
    if (!response?.ok) {
      let detail = "";
      try {
        detail = (await response.json())?.detail || "";
      } catch {
      }
      this.logger?.warn?.("music.convert.http_error", { status: Number(response?.status) || 0 });
      throw new Error(detail || "\u0421\u0435\u0440\u0432\u0438\u0441 \u043D\u0435 \u0441\u043C\u043E\u0433 \u043F\u0440\u0435\u043E\u0431\u0440\u0430\u0437\u043E\u0432\u0430\u0442\u044C \u0430\u0443\u0434\u0438\u043E\u0444\u0430\u0439\u043B.");
    }
    const blob = await response.blob();
    if (!blob || blob.size <= 0 || blob.size > 64 * 1024 * 1024) {
      throw new Error("\u0421\u0435\u0440\u0432\u0438\u0441 \u0432\u0435\u0440\u043D\u0443\u043B \u043F\u0443\u0441\u0442\u043E\u0439 \u0438\u043B\u0438 \u0441\u043B\u0438\u0448\u043A\u043E\u043C \u0431\u043E\u043B\u044C\u0448\u043E\u0439 MP3-\u0444\u0430\u0439\u043B.");
    }
    return new Blob([blob], { type: "audio/mpeg" });
  }
}
export {
  MusicMediaConverter
};
