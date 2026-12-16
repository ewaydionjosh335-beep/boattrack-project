// js/services/weatherService.js
const NAIVE_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

function parsePhtMs(value) {
  if (value instanceof Date) return value.getTime();
  const raw = String(value ?? '').trim();
  if (!raw) return NaN;
  return Date.parse(NAIVE_ISO_RE.test(raw) ? raw + '+08:00' : raw);
}

export const weatherService = {
  async fetchForTerminal(terminal, targetTime = null, { force = false } = {}) {
    const cacheKey = 'weather_cache_' + terminal.id;
    if (!force) {
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || 'null');
        const cachedAt = typeof cached?.cached_at === 'number'
          ? cached.cached_at
          : (typeof cached?.fetched_at === 'number' ? cached.fetched_at : Date.parse(cached?.fetched_at));
        if (cached && !cached.is_offline && Number.isFinite(cachedAt) && Date.now() - cachedAt < 30 * 60 * 1000) {
          // The cached record holds the whole hourly forecast, so re-select the
          // hour that matches this caller's targetTime instead of reusing whatever
          // hour (usually "now") the previous caller asked for.
          const base = cached.hourly ? { ...cached, ...pickHour(cached.hourly, targetTime) } : { ...cached };
          // Normalize fetched_at to ISO string even if a legacy cache entry stored a number.
          if (typeof base.fetched_at === 'number') base.fetched_at = new Date(base.fetched_at).toISOString();
          return base;
        }
      } catch (e) {}
    }
    let source = 'Open-Meteo';
    let data = null;
    // A hanging weather API used to leave scans with no result at all.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${terminal.lat}&longitude=${terminal.lng}&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m,visibility&forecast_days=3&timezone=Asia%2FManila`, { signal: controller.signal });
      if (!res.ok) throw new Error('bad');
      data = await res.json();
    } catch (e) {
      source = 'Weather Unavailable';
      data = null;
    } finally {
      clearTimeout(timer);
    }
    const record = buildRecord(terminal, source, data, targetTime);
    // Never cache offline fallback data — retry live Open-Meteo on the next request.
    if (!record.is_offline) {
      try {
        localStorage.setItem(cacheKey, JSON.stringify({ ...record, cached_at: Date.now() }));
      } catch (e) {}
    }
    return record;
  }
};

function pickHour(hourly, targetTime = null) {
  const target = targetTime ? parsePhtMs(targetTime) : Date.now();
  const targetMs = Number.isFinite(target) ? target : Date.now();
  let best = hourly[0];
  let bestDiff = Infinity;
  for (const h of hourly) {
    const hMs = parsePhtMs(h.for_time);
    const diff = Number.isFinite(hMs) ? Math.abs(hMs - targetMs) : Infinity;
    if (diff < bestDiff) {
      bestDiff = diff;
      best = h;
    }
  }
  return best;
}

function buildRecord(terminal, source, data, targetTime = null) {
  const now = new Date();
  const hourly = [];
  let isOffline = false;
  if (data && data.hourly && Array.isArray(data.hourly.time) && data.hourly.time.length > 0) {
    for (let i = 0; i < data.hourly.time.length; i++) {
      hourly.push({
        for_time: data.hourly.time[i],
        temperature_c: data.hourly.temperature_2m[i],
        precipitation_probability: data.hourly.precipitation_probability[i],
        precipitation_mm: data.hourly.precipitation[i],
        weather_code: data.hourly.weather_code[i],
        wind_speed_kmh: data.hourly.wind_speed_10m[i],
        wind_gust_kmh: data.hourly.wind_gusts_10m[i],
        visibility_m: data.hourly.visibility[i]
      });
    }
  } else {
    isOffline = true;
    source = 'Weather Unavailable';
    // Offline fallback explicitly flagged as unavailable so risk scans never
    // mistake missing live weather data for confirmed safe conditions.
    for (let i = 0; i < 72; i++) {
      const t = new Date(now.getTime() + i * 3600000);
      hourly.push({
        for_time: t.toISOString(),
        temperature_c: null,
        precipitation_probability: null,
        precipitation_mm: null,
        weather_code: null,
        wind_speed_kmh: null,
        wind_gust_kmh: null,
        visibility_m: null
      });
    }
  }
  // Find the hourly entry closest to targetTime (or now if not provided)
  const best = pickHour(hourly, targetTime);
  return {
    terminal_id: terminal.id,
    source,
    is_offline: isOffline,
    fetched_at: now.toISOString(),
    for_time: best.for_time,
    temperature_c: best.temperature_c,
    wind_speed_kmh: best.wind_speed_kmh,
    wind_gust_kmh: best.wind_gust_kmh,
    precipitation_probability: best.precipitation_probability,
    precipitation_mm: best.precipitation_mm,
    weather_code: best.weather_code,
    visibility_m: best.visibility_m,
    hourly
  };
}