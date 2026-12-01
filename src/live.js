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

/** Rough sunrise/sunset when we have no live data (clock-only fallback). */
export function fallbackSun(date = new Date()) {
  const d = new Date(date); d.setHours(6, 30, 0, 0);
  const rise = d.getTime(); d.setHours(18, 30, 0, 0);
  return { sunrise: rise, sunset: d.getTime() };
}

export async function getLocation(timeoutMs = 6000) {
  if (!('geolocation' in navigator)) return { ...DEFAULT_LOCATION };
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ...DEFAULT_LOCATION }), timeoutMs);
    navigator.geolocation.getCurrentPosition(
      (p) => { clearTimeout(timer); resolve({ lat: p.coords.latitude, lon: p.coords.longitude, label: 'Your location' }); },
      () => { clearTimeout(timer); resolve({ ...DEFAULT_LOCATION }); },
      { timeout: timeoutMs - 500, maximumAge: 600000 },
    );
  });
}

export async function fetchLiveWeather(loc, fetchImpl = fetch) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}`
    + '&current=temperature_2m,weather_code,wind_speed_10m,cloud_cover,is_day&daily=sunrise,sunset&timezone=auto&forecast_days=1';
  const res = await fetchImpl(url);
  if (!res.ok) throw new Error(`open-meteo ${res.status}`);
  const j = await res.json();
  const c = j.current;
  const weather = mapWeather(c.weather_code, { cloudCover: c.cloud_cover, windKmh: c.wind_speed_10m });
  // Open-Meteo returns local-time ISO strings for the requested timezone; offset is given in seconds.
  const off = (j.utc_offset_seconds || 0) * 1000;
  const toMs = (iso) => Date.parse(iso + 'Z') - off;
  return {
    weather, tempC: c.temperature_2m, isDay: !!c.is_day,
    sunrise: toMs(j.daily.sunrise[0]), sunset: toMs(j.daily.sunset[0]),
    fetchedAt: Date.now(),
  };
}
