import { unstable_cache } from 'next/cache';
import { CLIMBING_ZONES, ClimbingZone } from '@/lib/climbingAreas';

export const WEATHER_CACHE_TTL_SECONDS = 3600; // 1 hour
export const WEATHER_CACHE_TTL_MS = WEATHER_CACHE_TTL_SECONDS * 1000;

const WINDGURU_MIN_INTERVAL_MS = 1500;
const WINDGURU_JITTER_MS = 400;
const WINDGURU_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes circuit breaker on rate limit / block
const UPSTREAM_TIMEOUT_MS = 7000;
const STALE_FALLBACK_MAX_AGE_MS = 24 * 60 * 60 * 1000; // Keep stale fallback up to 24h in memory

export interface WeatherHourlyItem {
  time: string;
  hour: string;
  day: string;
  temp: number;
  precipMm: number;
  precipProb: number;
  windKmH: number;
  gustsKmH: number;
  condition: string;
  isClimbable: boolean;
}

export interface WeatherDailyItem {
  date: string;
  dayName: string;
  minTemp: number;
  maxTemp: number;
  rainSumMm: number;
  rainProbMax: number;
  condition: string;
  climbingScore: number;
}

export interface ClimbingVerdict {
  status: 'excelente' | 'bueno' | 'regular' | 'no_recomendable';
  score: number;
  badgeText: string;
  color: 'green' | 'blue' | 'amber' | 'red';
  reason: string;
  bestWindow: string;
  rainAlert: string;
}

export interface WeatherResponseData {
  zoneId: string;
  source: 'windguru' | 'open-meteo' | 'hybrid';
  spotId?: string;
  spotName?: string;
  lat?: number;
  lon?: number;
  cached: boolean;
  stale?: boolean;
  cacheTtlSeconds: number;
  current: {
    temp: number;
    windKmH: number;
    humidity?: number;
    rainMm: number;
    condition: string;
    updatedAt: string;
  };
  verdict: ClimbingVerdict;
  hourly: WeatherHourlyItem[];
  daily: WeatherDailyItem[];
}

interface OpenMeteoPayload {
  fetchedAt: string;
  current: WeatherResponseData['current'];
  hourly: WeatherHourlyItem[];
  daily: WeatherDailyItem[];
  verdict: ClimbingVerdict;
}

interface WindguruPayload {
  fetchedAt: string;
  spotName: string;
  hourly: {
    hour: string;
    day: string;
    temp: number;
    precipMm: number;
    windKmH: number;
    gustsKmH: number;
  }[];
}

// ============================================================================
// Server-side rate limiting, deduplication, and L1/stale caches
// ============================================================================

const l1ZoneCache = new Map<string, { timestamp: number; data: WeatherResponseData }>();
const staleZoneCache = new Map<string, { timestamp: number; data: WeatherResponseData }>();
const inFlightZones = new Map<string, Promise<WeatherResponseData>>();

const l1WindguruCache = new Map<string, { timestamp: number; data: WindguruPayload }>();
const inFlightWindguru = new Map<string, Promise<WindguruPayload | null>>();

let windguruQueue: Promise<void> = Promise.resolve();
let lastWindguruRequestAt = 0;
let windguruBlockedUntil = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scheduleWindguruTask<T>(task: () => Promise<T>): Promise<T> {
  const resultPromise = windguruQueue.then(async () => {
    const now = Date.now();
    const jitter = Math.floor(Math.random() * WINDGURU_JITTER_MS);
    const waitMs = Math.max(0, lastWindguruRequestAt + WINDGURU_MIN_INTERVAL_MS + jitter - now);
    if (waitMs > 0) {
      await sleep(waitMs);
    }
    lastWindguruRequestAt = Date.now();
    return task();
  });

  // Ensure the queue chain never stays rejected
  windguruQueue = resultPromise.then(
    () => undefined,
    () => undefined
  );

  return resultPromise;
}

// ============================================================================
// Zone resolution & strict whitelist validation
// ============================================================================

export function resolveClimbingZone(params: {
  zoneId?: string | null;
  spotId?: string | null;
  lat?: string | null;
  lon?: string | null;
}): ClimbingZone | null {
  const { zoneId, spotId, lat, lon } = params;

  if (zoneId) {
    return CLIMBING_ZONES.find((z) => z.id === zoneId) || null;
  }

  // Legacy query compatibility: only allow requests matching a known zone in CLIMBING_ZONES
  const parsedLat = lat ? parseFloat(lat) : undefined;
  const parsedLon = lon ? parseFloat(lon) : undefined;

  if (parsedLat !== undefined && parsedLon !== undefined && !Number.isNaN(parsedLat) && !Number.isNaN(parsedLon)) {
    const byCoords = CLIMBING_ZONES.find(
      (z) => Math.abs(z.lat - parsedLat) < 0.01 && Math.abs(z.lon - parsedLon) < 0.01
    );
    if (byCoords) return byCoords;
  }

  if (spotId) {
    return CLIMBING_ZONES.find((z) => z.windguruSpotId === spotId) || null;
  }

  return null;
}

// ============================================================================
// Weather parsing & climbing verdict logic
// ============================================================================

function weatherCodeToCondition(code: number): string {
  if (code === 0) return 'Despejado';
  if (code === 1 || code === 2) return 'Parcialmente nublado';
  if (code === 3) return 'Nublado';
  if ([45, 48].includes(code)) return 'Niebla';
  if ([51, 53, 55].includes(code)) return 'Llovizna';
  if ([61, 63, 65].includes(code)) return 'Lluvia';
  if ([71, 73, 75].includes(code)) return 'Nieve';
  if ([80, 81, 82].includes(code)) return 'Chaparrones';
  if ([95, 96, 99].includes(code)) return 'Tormenta eléctrica';
  return 'Nublado';
}

function calculateClimbingVerdict(
  currentTemp: number,
  currentWind: number,
  hourly: WeatherHourlyItem[]
): ClimbingVerdict {
  const todayDaylight = hourly.slice(0, 16);
  const maxRain = Math.max(...todayDaylight.map((h) => h.precipMm), 0);
  const maxRainProb = Math.max(...todayDaylight.map((h) => h.precipProb), 0);
  const maxWind = Math.max(...todayDaylight.map((h) => h.windKmH), currentWind);
  const minTemp = Math.min(...todayDaylight.map((h) => h.temp), currentTemp);

  const climbableHours = todayDaylight.filter(
    (h) => h.precipMm < 0.2 && h.precipProb < 35 && h.temp >= 10 && h.temp <= 30 && h.windKmH < 40
  );

  let bestWindow = 'Todo el día';
  if (climbableHours.length > 0) {
    bestWindow = `${climbableHours[0].hour} a ${climbableHours[climbableHours.length - 1].hour}`;
  } else {
    bestWindow = 'Ventana reducida o no recomendada';
  }

  let rainAlert = 'Sin lluvia prevista hoy';
  const firstRainHour = todayDaylight.find((h) => h.precipMm >= 0.5 || h.precipProb >= 50);
  if (firstRainHour) {
    rainAlert = `Lluvia esperada hacia las ${firstRainHour.hour} (${
      firstRainHour.precipMm > 0 ? `${firstRainHour.precipMm} mm` : `${firstRainHour.precipProb}% prob.`
    })`;
  }

  if (maxRain >= 2.0 || maxRainProb >= 70) {
    return {
      status: 'no_recomendable',
      score: 25,
      badgeText: 'No recomendable / Lluvia',
      color: 'red',
      reason: 'Riesgo alto de lluvia o roca mojada. Se desaconseja ir a escalar vías expuestas.',
      bestWindow: 'No recomendable hoy',
      rainAlert,
    };
  }

  if (maxRain >= 0.5 || maxRainProb >= 45 || maxWind >= 50 || minTemp < 5) {
    return {
      status: 'regular',
      score: 55,
      badgeText: 'Condición Regular / Precaución',
      color: 'amber',
      reason:
        maxWind >= 50
          ? 'Vientos fuertes en altura. Buscar sectores resguardados.'
          : maxRain > 0
          ? 'Inestable con posibles lloviznas intermitentes. Salir temprano y prever escape.'
          : 'Temperatura muy baja. Llevar abrigo térmico y calentar dedos.',
      bestWindow,
      rainAlert,
    };
  }

  if (currentTemp >= 14 && currentTemp <= 25 && maxWind < 30 && maxRain < 0.1) {
    return {
      status: 'excelente',
      score: 95,
      badgeText: 'Excelente para escalar',
      color: 'green',
      reason: 'Condición de adherencia óptima, temperatura templada y cielo seco. ¡Ideal para apretar proyectos!',
      bestWindow,
      rainAlert,
    };
  }

  return {
    status: 'bueno',
    score: 80,
    badgeText: 'Buena para escalar',
    color: 'blue',
    reason:
      currentTemp > 25
        ? 'Temperatura cálida: buscar paredes con orientación a la sombra.'
        : 'Clima fresco y seco: excelente para boulder y deportiva.',
    bestWindow,
    rainAlert,
  };
}

// ============================================================================
// Upstream fetchers wrapped with Next.js persistent Data Cache (1 hour TTL)
// ============================================================================

async function fetchOpenMeteoRaw(lat: number, lon: number): Promise<OpenMeteoPayload> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_gusts_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,weather_code&timezone=America%2FArgentina%2FCordoba&forecast_days=3`;

  const res = await fetch(url, {
    headers: { 'User-Agent': 'ClipApp/1.0' },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    next: { revalidate: WEATHER_CACHE_TTL_SECONDS },
  });

  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }

  const data = await res.json();
  const fetchedAt = new Date().toISOString();

  const current = {
    temp: Math.round(data.current.temperature_2m),
    windKmH: Math.round(data.current.wind_speed_10m),
    humidity: Math.round(data.current.relative_humidity_2m),
    rainMm: Number(data.current.precipitation || 0),
    condition: weatherCodeToCondition(data.current.weather_code),
    updatedAt: fetchedAt,
  };

  const hourlyTimes: string[] = data.hourly.time || [];
  const hourlyTemps: number[] = data.hourly.temperature_2m || [];
  const hourlyPrecip: number[] = data.hourly.precipitation || [];
  const hourlyProb: number[] = data.hourly.precipitation_probability || [];
  const hourlyWind: number[] = data.hourly.wind_speed_10m || [];
  const hourlyGusts: number[] = data.hourly.wind_gusts_10m || [];
  const hourlyCodes: number[] = data.hourly.weather_code || [];

  const nowMs = Date.now();
  const todayArDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Cordoba',
  }).format(new Date(nowMs));

  const nowHourIndex = Math.max(
    0,
    hourlyTimes.findIndex((t) => new Date(`${t}-03:00`).getTime() >= nowMs - 3600000)
  );

  const hourly: WeatherHourlyItem[] = [];
  const dayNamesShort = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  for (let i = nowHourIndex; i < Math.min(nowHourIndex + 36, hourlyTimes.length); i++) {
    const rawTime = hourlyTimes[i];
    const datePart = rawTime.slice(0, 10);
    const hourStr = rawTime.slice(11, 16) || '00:00';
    const d = new Date(`${datePart}T12:00:00-03:00`);
    const isToday = datePart === todayArDate;
    const dayLabel = isToday ? 'Hoy' : dayNamesShort[d.getDay()];

    const temp = Math.round(hourlyTemps[i]);
    const precipMm = Number((hourlyPrecip[i] || 0).toFixed(1));
    const precipProb = Math.round(hourlyProb[i] || 0);
    const windKmH = Math.round(hourlyWind[i] || 0);
    const gustsKmH = Math.round(hourlyGusts[i] || 0);
    const condition = weatherCodeToCondition(hourlyCodes[i]);

    hourly.push({
      time: hourlyTimes[i],
      hour: hourStr,
      day: dayLabel,
      temp,
      precipMm,
      precipProb,
      windKmH,
      gustsKmH,
      condition,
      isClimbable: precipMm < 0.2 && precipProb < 40 && windKmH < 45,
    });
  }

  const daily: WeatherDailyItem[] = [];
  const dailyDates: string[] = data.daily.time || [];
  const dailyMaxTemps: number[] = data.daily.temperature_2m_max || [];
  const dailyMinTemps: number[] = data.daily.temperature_2m_min || [];
  const dailyPrecipSum: number[] = data.daily.precipitation_sum || [];
  const dailyRainProbMax: number[] = data.daily.precipitation_probability_max || [];
  const dailyCodes: number[] = data.daily.weather_code || [];

  for (let i = 0; i < Math.min(3, dailyDates.length); i++) {
    const d = new Date(`${dailyDates[i]}T12:00:00`);
    const dayName = i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : dayNamesShort[d.getDay()];
    const rainMm = Number((dailyPrecipSum[i] || 0).toFixed(1));
    const rainProb = Math.round(dailyRainProbMax[i] || 0);

    let score = 90;
    if (rainMm > 2 || rainProb > 60) score = 25;
    else if (rainMm > 0.5 || rainProb > 40) score = 55;
    else if (dailyMaxTemps[i] > 32 || dailyMinTemps[i] < 4) score = 70;

    daily.push({
      date: dailyDates[i],
      dayName,
      minTemp: Math.round(dailyMinTemps[i]),
      maxTemp: Math.round(dailyMaxTemps[i]),
      rainSumMm: rainMm,
      rainProbMax: rainProb,
      condition: weatherCodeToCondition(dailyCodes[i]),
      climbingScore: score,
    });
  }

  const verdict = calculateClimbingVerdict(current.temp, current.windKmH, hourly);

  return {
    fetchedAt,
    current,
    verdict,
    hourly,
    daily,
  };
}

const getPersistentOpenMeteo = unstable_cache(
  async (zoneId: string, lat: number, lon: number) => {
    return fetchOpenMeteoRaw(lat, lon);
  },
  ['clipapp-open-meteo-v1'],
  { revalidate: WEATHER_CACHE_TTL_SECONDS }
);

async function fetchWindguruRaw(spotId: string): Promise<WindguruPayload> {
  if (Date.now() < windguruBlockedUntil) {
    throw new Error('WINDGURU_COOLDOWN_ACTIVE');
  }

  return scheduleWindguruTask(async () => {
    if (Date.now() < windguruBlockedUntil) {
      throw new Error('WINDGURU_COOLDOWN_ACTIVE');
    }

    const url = `https://wap2.windguru.cz/view.php?sc=${encodeURIComponent(spotId)}&m=3&full=1`;
    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'es-AR,es;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      next: { revalidate: WEATHER_CACHE_TTL_SECONDS },
    });

    if (res.status === 403 || res.status === 429 || res.status === 503) {
      windguruBlockedUntil = Date.now() + WINDGURU_COOLDOWN_MS;
      console.warn(
        `[WeatherService] Windguru returned HTTP ${res.status} for spot ${spotId}. Activating 15-minute cooldown.`
      );
      throw new Error(`WINDGURU_BLOCKED_${res.status}`);
    }

    if (!res.ok) {
      throw new Error(`WINDGURU_HTTP_${res.status}`);
    }

    const html = await res.text();
    const lowerHtml = html.toLowerCase();

    if (
      lowerHtml.includes('too many requests') ||
      lowerHtml.includes('access denied') ||
      lowerHtml.includes('captcha') ||
      lowerHtml.includes('blocked')
    ) {
      windguruBlockedUntil = Date.now() + WINDGURU_COOLDOWN_MS;
      console.warn(
        `[WeatherService] Windguru anti-bot/block page detected for spot ${spotId}. Activating 15-minute cooldown.`
      );
      throw new Error('WINDGURU_BLOCK_PAGE');
    }

    const titleMatch = html.match(/<title>(.*?)<\/title>/i);
    const spotName = titleMatch ? titleMatch[1].trim() : `Spot ${spotId}`;

    const rowMatches = html.match(/<tr>([\s\S]*?)<\/tr>/gi);
    if (!rowMatches || rowMatches.length < 7) {
      throw new Error('WINDGURU_PARSE_ERROR');
    }

    const extractTds = (rowStr: string) => {
      const tds = rowStr.match(/<td[^>]*>([\s\S]*?)<\/td>/gi) || [];
      return tds.map((td) => td.replace(/<[^>]+>/g, ' ').replace(/&#160;/g, '0').trim());
    };

    const timeRow = extractTds(rowMatches[0]).slice(1);
    const windRow = extractTds(rowMatches[1]).slice(1);
    const gustRow = extractTds(rowMatches[2]).slice(1);
    const tempRow = extractTds(rowMatches[4]).slice(1);
    const precipRow = extractTds(rowMatches[6]).slice(1);

    const hourly: WindguruPayload['hourly'] = [];
    let currentDay = 'Hoy';

    for (let i = 0; i < Math.min(36, timeRow.length); i++) {
      const tText = timeRow[i] || '';
      const parts = tText.split(/\s+/);
      let hour = tText;
      if (parts.length >= 2) {
        currentDay = parts[0];
        hour = parts[1];
      } else if (parts.length === 1 && parts[0].includes('h')) {
        hour = parts[0];
      }

      const windKnots = parseFloat(windRow[i]) || 0;
      const gustKnots = parseFloat(gustRow[i]) || windKnots;
      const windKmH = Math.round(windKnots * 1.852);
      const gustsKmH = Math.round(gustKnots * 1.852);

      const temp = Math.round(parseFloat(tempRow[i]) || 18);
      const precipRaw = precipRow[i] || '0';
      const precipMm = parseFloat(precipRaw.replace('-', '0')) || 0;

      hourly.push({
        hour: hour.replace('h', ':00'),
        day: currentDay,
        temp,
        precipMm,
        windKmH,
        gustsKmH,
      });
    }

    if (hourly.length === 0) {
      throw new Error('WINDGURU_EMPTY_DATA');
    }

    return {
      fetchedAt: new Date().toISOString(),
      spotName,
      hourly,
    };
  });
}

const getPersistentWindguruSpot = unstable_cache(
  async (spotId: string) => {
    return fetchWindguruRaw(spotId);
  },
  ['clipapp-windguru-spot-v1'],
  { revalidate: WEATHER_CACHE_TTL_SECONDS }
);

async function getWindguruSpotSafe(spotId: string): Promise<WindguruPayload | null> {
  const l1 = l1WindguruCache.get(spotId);
  if (l1 && Date.now() - l1.timestamp < WEATHER_CACHE_TTL_MS) {
    return l1.data;
  }

  const existingInFlight = inFlightWindguru.get(spotId);
  if (existingInFlight) {
    return existingInFlight;
  }

  const promise = (async () => {
    try {
      const data = await getPersistentWindguruSpot(spotId);
      const fetchedAtMs = new Date(data.fetchedAt).getTime();
      l1WindguruCache.set(spotId, {
        timestamp: Number.isNaN(fetchedAtMs) ? Date.now() : fetchedAtMs,
        data,
      });
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== 'WINDGURU_COOLDOWN_ACTIVE') {
        console.warn(`[WeatherService] Windguru unavailable for spot ${spotId}: ${msg}`);
      }
      // Return slightly stale L1 Windguru data if we have it within 3 hours
      if (l1 && Date.now() - l1.timestamp < 3 * WEATHER_CACHE_TTL_MS) {
        return l1.data;
      }
      return null;
    } finally {
      inFlightWindguru.delete(spotId);
    }
  })();

  inFlightWindguru.set(spotId, promise);
  return promise;
}

// ============================================================================
// Main entry point: getWeatherForZone
// ============================================================================

export async function getWeatherForZone(zone: ClimbingZone): Promise<WeatherResponseData> {
  const now = Date.now();

  // 1. L1 in-memory cache check
  const l1 = l1ZoneCache.get(zone.id);
  if (l1 && now - l1.timestamp < WEATHER_CACHE_TTL_MS) {
    return {
      ...l1.data,
      cached: true,
    };
  }

  // 2. Deduplicate concurrent requests for the same zone
  const existingInFlight = inFlightZones.get(zone.id);
  if (existingInFlight) {
    const shared = await existingInFlight;
    return { ...shared, cached: true };
  }

  const computePromise = (async (): Promise<WeatherResponseData> => {
    const startMs = Date.now();

    let omData: OpenMeteoPayload | null = null;
    try {
      omData = await getPersistentOpenMeteo(zone.id, zone.lat, zone.lon);
    } catch (err) {
      console.warn(`[WeatherService] Open-Meteo fetch failed for ${zone.id}:`, err);
    }

    let wgData: WindguruPayload | null = null;
    if (zone.windguruSpotId) {
      wgData = await getWindguruSpotSafe(zone.windguruSpotId);
    }

    let assembled: WeatherResponseData | null = null;

    if (omData && omData.current && omData.hourly) {
      const omFetchedMs = new Date(omData.fetchedAt).getTime();
      const wgFetchedMs = wgData ? new Date(wgData.fetchedAt).getTime() : 0;
      const latestFetchedAt =
        wgData && wgFetchedMs > omFetchedMs ? wgData.fetchedAt : omData.fetchedAt;
      const wasServedFromCache =
        Date.now() - new Date(latestFetchedAt).getTime() > 5000 ||
        (omFetchedMs < startMs - 1000 && (!wgData || wgFetchedMs < startMs - 1000));

      if (wgData && wgData.hourly.length > 0) {
        const enrichedHourly = omData.hourly.map((h, idx) => {
          const wgItem = wgData!.hourly[idx];
          if (!wgItem) return h;
          return {
            ...h,
            temp: wgItem.temp ?? h.temp,
            precipMm: wgItem.precipMm ?? h.precipMm,
            windKmH: wgItem.windKmH ?? h.windKmH,
            gustsKmH: wgItem.gustsKmH ?? h.gustsKmH,
          };
        });

        const currentTemp = wgData.hourly[0]?.temp ?? omData.current.temp;
        const currentWind = wgData.hourly[0]?.windKmH ?? omData.current.windKmH;
        const verdict = calculateClimbingVerdict(currentTemp, currentWind, enrichedHourly);

        assembled = {
          zoneId: zone.id,
          source: 'hybrid',
          spotId: zone.windguruSpotId,
          spotName: wgData.spotName,
          lat: zone.lat,
          lon: zone.lon,
          cached: wasServedFromCache,
          cacheTtlSeconds: WEATHER_CACHE_TTL_SECONDS,
          current: {
            ...omData.current,
            temp: currentTemp,
            windKmH: currentWind,
            updatedAt: latestFetchedAt,
          },
          verdict,
          hourly: enrichedHourly,
          daily: omData.daily || [],
        };
      } else {
        assembled = {
          zoneId: zone.id,
          source: 'open-meteo',
          spotId: zone.windguruSpotId,
          lat: zone.lat,
          lon: zone.lon,
          cached: Date.now() - omFetchedMs > 5000,
          cacheTtlSeconds: WEATHER_CACHE_TTL_SECONDS,
          current: {
            ...omData.current,
            updatedAt: omData.fetchedAt,
          },
          verdict: omData.verdict,
          hourly: omData.hourly,
          daily: omData.daily || [],
        };
      }
    } else if (wgData && wgData.hourly.length > 0) {
      const first = wgData.hourly[0];
      const hourlyItems: WeatherHourlyItem[] = wgData.hourly.map((h, i) => ({
        time: `+${i}h`,
        hour: h.hour,
        day: h.day,
        temp: h.temp,
        precipMm: h.precipMm,
        precipProb: h.precipMm > 0 ? 80 : 5,
        windKmH: h.windKmH,
        gustsKmH: h.gustsKmH,
        condition: h.precipMm > 0.5 ? 'Lluvia' : h.precipMm > 0 ? 'Llovizna' : 'Despejado / Viento',
        isClimbable: h.precipMm < 0.2 && h.windKmH < 45,
      }));

      const verdict = calculateClimbingVerdict(first.temp, first.windKmH, hourlyItems);
      const wgFetchedMs = new Date(wgData.fetchedAt).getTime();

      assembled = {
        zoneId: zone.id,
        source: 'windguru',
        spotId: zone.windguruSpotId,
        spotName: wgData.spotName,
        lat: zone.lat,
        lon: zone.lon,
        cached: Date.now() - wgFetchedMs > 5000,
        cacheTtlSeconds: WEATHER_CACHE_TTL_SECONDS,
        current: {
          temp: first.temp,
          windKmH: first.windKmH,
          rainMm: first.precipMm,
          condition: first.precipMm > 0 ? 'Lluvia' : 'Despejado',
          updatedAt: wgData.fetchedAt,
        },
        verdict,
        hourly: hourlyItems,
        daily: [],
      };
    }

    if (assembled) {
      const cacheTimestamp = new Date(assembled.current.updatedAt).getTime();
      const safeTimestamp = Number.isNaN(cacheTimestamp) ? Date.now() : cacheTimestamp;
      l1ZoneCache.set(zone.id, { timestamp: safeTimestamp, data: assembled });
      staleZoneCache.set(zone.id, { timestamp: safeTimestamp, data: assembled });
      return assembled;
    }

    // Fallback to last valid cached data if upstream failed completely
    const stale = staleZoneCache.get(zone.id);
    if (stale && Date.now() - stale.timestamp < STALE_FALLBACK_MAX_AGE_MS) {
      return {
        ...stale.data,
        cached: true,
        stale: true,
      };
    }

    throw new Error(`No se pudo obtener el pronóstico para ${zone.nombre}`);
  })();

  inFlightZones.set(zone.id, computePromise);
  try {
    return await computePromise;
  } finally {
    inFlightZones.delete(zone.id);
  }
}
