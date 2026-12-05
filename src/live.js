// Real-world sync: location, live weather (Open-Meteo, no API key), sunrise/sunset.
// Pure helpers are unit-tested in Node; only the fetch/geolocation wrappers touch the browser.

export const DEFAULT_LOCATION = { lat: 41.4993, lon: -81.6944, label: 'Cleveland, OH (default)' };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** WMO weather code -> world weather target. */
export function mapWeather(code, { cloudCover = 0, windKmh = 0 } = {}) {
  const w = { precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: clamp(cloudCover / 100, 0, 1), wind: clamp(windKmh / 45, 0, 1), label: 'Clear' };
  const rain = (i, label) => { w.precip = 'rain'; w.intensity = i; w.clouds = Math.max(w.clouds, 0.8); w.label = label; };
  const snow = (i, label) => { w.precip = 'snow'; w.intensity = i; w.clouds = Math.max(w.clouds, 0.8); w.label = label; };
  switch (code) {
    case 0: w.label = 'Clear'; break;
    case 1: w.label = 'Mostly clear'; break;
    case 2: w.label = 'Partly cloudy'; break;
    case 3: w.label = 'Overcast'; w.clouds = Math.max(w.clouds, 0.9); break;
    case 45: case 48: w.fog = 0.8; w.label = 'Fog'; break;
    case 51: rain(0.25, 'Light drizzle'); break;
    case 53: rain(0.4, 'Drizzle'); break;
    case 55: rain(0.55, 'Heavy drizzle'); break;
    case 56: case 57: rain(0.45, 'Freezing drizzle'); break;
    case 61: rain(0.35, 'Light rain'); break;
    case 63: rain(0.6, 'Rain'); break;
    case 65: rain(0.9, 'Heavy rain'); break;
    case 66: case 67: rain(0.65, 'Freezing rain'); break;
    case 71: snow(0.3, 'Light snow'); break;
    case 73: snow(0.6, 'Snow'); break;
    case 75: snow(0.9, 'Heavy snow'); break;
    case 77: snow(0.3, 'Snow grains'); break;
    case 80: rain(0.35, 'Rain showers'); break;
    case 81: rain(0.6, 'Rain showers'); break;
    case 82: rain(0.95, 'Violent showers'); break;
    case 85: snow(0.4, 'Snow showers'); break;
    case 86: snow(0.8, 'Heavy snow showers'); break;
    case 95: rain(0.8, 'Thunderstorm'); w.thunder = true; break;
    case 96: case 99: rain(1, 'Thunderstorm with hail'); w.thunder = true; break;
    default: w.label = `Code ${code}`;
  }
  return w;
}

const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** 0 = night, 1 = full day, ~0.5 = dusk/dawn. Twilight blends over `twilightMin` either side. */
export function daylightFactor(nowMs, sunriseMs, sunsetMs, twilightMin = 35) {
  const tw = twilightMin * 60000;
  return smooth(sunriseMs - tw, sunriseMs + tw, nowMs) * (1 - smooth(sunsetMs - tw, sunsetMs + tw, nowMs));
}

/** Whether villagers should emit cold-breath puffs: uses live tempC when known, otherwise defaults to cold for winter themes. */
export function isColdForBreath(tempC, theme) {
  if (tempC != null) return tempC < 6;
  if (theme?.coldByDefault != null) return !!theme.coldByDefault;
  return theme?.id === 'victorian' || theme?.id === 'winterbox' || theme?.id === 'winter';
}

/** Rough sunrise/sunset when we have no live data (clock-only fallback). */
export function fallbackSun(date = new Date()) {
  const d = new Date(date); d.setHours(6, 30, 0, 0);
  const rise = d.getTime(); d.setHours(18, 30, 0, 0);
  return { sunrise: rise, sunset: d.getTime() };
}

/**
 * Where the frame is. The browser's own location (asks the viewer once) first; if that is declined, unavailable or too
 * slow, approximate by IP address (no prompt, city-level, good enough for weather and sunrise); last resort the default.
 */
export async function getLocation(timeoutMs = 6000) {
  const ipGuess = async () => {
    try {
      const r = await fetch('https://get.geojs.io/v1/ip/geo.json', { cache: 'no-store' }); if (!r.ok) throw new Error(String(r.status));
      const d = await r.json(); const lat = Number(d.latitude), lon = Number(d.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon, label: d.city || 'Your area' };
    } catch { /* offline or blocked */ }
    return { ...DEFAULT_LOCATION };
  };
  if (!('geolocation' in navigator)) return ipGuess();
  return new Promise((resolve) => {
    let done = false; const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const timer = setTimeout(() => ipGuess().then(finish), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(timer); finish({ lat: p.coords.latitude, lon: p.coords.longitude, label: 'Your location' }); },
      () => { clearTimeout(timer); ipGuess().then(finish); },
      { timeout: timeoutMs - 500, maximumAge: 600000 },
    );
  });
}

/** World Weather Online code (used by wttr.in) -> world weather target. */
export function mapWWO(code, { cloudCover = 0, windKmh = 0 } = {}) {
  const c = Number(code);
  const base = (code2) => mapWeather(code2, { cloudCover, windKmh });
  if (c === 113) return base(0);
  if (c === 116) return base(2);
  if (c === 119) return base(3);
  if (c === 122) return base(3);
  if (c === 143 || c === 248 || c === 260) return base(45);
  if ([176, 263, 266].includes(c)) return base(c === 176 ? 80 : 51);
  if ([293, 296].includes(c)) return base(61);
  if ([299, 302, 353].includes(c)) return base(c === 353 ? 80 : 63);
  if ([305, 308, 356, 359].includes(c)) return base(c >= 356 ? 82 : 65);
  if ([281, 284, 311, 314].includes(c)) return base(66);
  if ([179, 323, 326, 368].includes(c)) return base(71);
  if ([227, 329, 332, 371].includes(c)) return base(73);
  if ([230, 335, 338, 395].includes(c)) return base(75);
  if ([182, 185, 317, 320, 350, 362, 365, 374, 377].includes(c)) return base(c === 350 || c >= 362 ? 85 : 67);
  if ([200, 386, 389, 392].includes(c)) return base(c === 389 ? 96 : 95);
  return mapWeather(-1, { cloudCover, windKmh });
}

/**
 * Sunrise/sunset in epoch ms for the solar day whose noon is nearest to `date` (NOAA solar equations, on-device).
 * Picking the nearest solar noon keeps the pair on the right calendar day at any longitude. null in polar day/night.
 */
export function sunTimes(lat, lon, date = new Date()) {
  const rad = Math.PI / 180;
  const jdNow = date.getTime() / 86400000 + 2440587.5;
  const n = Math.round(jdNow - 2451545.0 + 0.0008 + lon / 360);          // solar-day index whose transit is closest to now
  const jStar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lam = (M + C + 180 + 102.9372) % 360;
  const jTransit = 2451545.0 + jStar + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
  const sinD = Math.sin(lam * rad) * Math.sin(23.4397 * rad);
  const cosD = Math.cos(Math.asin(sinD));
  const cosH = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * sinD) / (Math.cos(lat * rad) * cosD);
  if (cosH > 1 || cosH < -1) return null;
  const H = Math.acos(cosH) / rad / 360;
  const toMs = (jd) => (jd - 2440587.5) * 86400000;
  return { sunrise: toMs(jTransit - H), sunset: toMs(jTransit + H) };
}

const CACHE_KEY = 'mw-live-weather-v1';
function readCache(maxAgeMs) {
  try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (c && Date.now() - c.at < maxAgeMs) return c; } catch { /* no storage */ }
  return null;
}
function writeCache(loc, data) { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), lat: loc.lat, lon: loc.lon, data })); } catch { /* no storage */ } }

async function fromOpenMeteo(loc, fetchImpl) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}`
    + '&current=temperature_2m,weather_code,wind_speed_10m,cloud_cover,is_day&timezone=auto&forecast_days=1';
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`open-meteo ${res.status}`);
  const j = await res.json(); const c = j.current;
  return { weather: mapWeather(c.weather_code, { cloudCover: c.cloud_cover, windKmh: c.wind_speed_10m }), tempC: c.temperature_2m, source: 'open-meteo' };
}
async function fromWttr(loc, fetchImpl) {
  const res = await fetchImpl(`https://wttr.in/${loc.lat.toFixed(3)},${loc.lon.toFixed(3)}?format=j1`);
  if (!res.ok) throw new Error(`wttr.in ${res.status}`);
  const j = await res.json(); const c = j.current_condition?.[0];
  if (!c) throw new Error('wttr.in: no current conditions');
  return { weather: mapWWO(c.weatherCode, { cloudCover: Number(c.cloudcover), windKmh: Number(c.windspeedKmph) }), tempC: Number(c.temp_C), source: 'wttr.in' };
}

/** Conditions come from Open-Meteo, then wttr.in, then a recent on-device cache; sun times are always computed locally. */
export async function fetchLiveWeather(loc, fetchImpl = fetch) {
  const sun = sunTimes(loc.lat, loc.lon) || fallbackSun();
  let got = null; const errs = [];
  for (const provider of [fromOpenMeteo, fromWttr]) {
    try { got = await provider(loc, fetchImpl); break; } catch (e) { errs.push(e.message); }
  }
  if (got) { writeCache(loc, got); }
  else {
    const c = readCache(6 * 3600000);
    if (!c || Math.abs(c.lat - loc.lat) > 0.5 || Math.abs(c.lon - loc.lon) > 0.5) throw new Error(errs.join('; ') || 'no weather source reachable');
    got = { ...c.data, source: `${c.data.source} (cached)` };
  }
  return { ...got, isDay: Date.now() > sun.sunrise && Date.now() < sun.sunset, sunrise: sun.sunrise, sunset: sun.sunset, fetchedAt: Date.now() };
}
