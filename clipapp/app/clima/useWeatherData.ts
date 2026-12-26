'use client';

import { useState, useEffect, useRef, useMemo } from 'react';
import { ClimbingZone } from '@/lib/climbingAreas';

export interface WeatherData {
  zoneId?: string;
  source: string;
  spotName?: string;
  cached?: boolean;
  stale?: boolean;
  cacheTtlSeconds?: number;
  current: {
    temp: number;
    windKmH: number;
    humidity?: number;
    rainMm: number;
    condition: string;
    updatedAt: string;
  };
  verdict: {
    status: 'excelente' | 'bueno' | 'regular' | 'no_recomendable';
    score: number;
    badgeText: string;
    color: 'green' | 'blue' | 'amber' | 'red';
    reason: string;
    bestWindow: string;
    rainAlert: string;
  };
  hourly: Array<{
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
  }>;
  daily: Array<{
    date: string;
    dayName: string;
    minTemp: number;
    maxTemp: number;
    rainSumMm: number;
    rainProbMax: number;
    condition: string;
    climbingScore: number;
  }>;
}

interface StoredCacheEntry {
  data: WeatherData;
  storedAt: number;
}

const STORAGE_KEY = 'clipapp_clima_cache_v1';
export const CLIENT_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const CACHE_HIT_DELAY_MS = 120;
const OPEN_METEO_MISS_DELAY_MS = 250;
const WINDGURU_MISS_DELAY_MS = 1600;

function readStorageCache(): Record<string, StoredCacheEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, StoredCacheEntry>;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeStorageCache(entries: Record<string, StoredCacheEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage quota or private-browsing errors
  }
}

function isEntryFresh(entry: StoredCacheEntry | undefined, now: number): boolean {
  if (!entry) return false;
  const updatedMs = new Date(entry.data.current.updatedAt).getTime();
  const referenceMs = !Number.isNaN(updatedMs) ? Math.min(updatedMs, entry.storedAt) : entry.storedAt;
  return now - referenceMs < CLIENT_CACHE_TTL_MS;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function useWeatherData(visibleZones: ClimbingZone[]) {
  const [cacheEntries, setCacheEntries] = useState<Record<string, StoredCacheEntry>>({});
  const [hydrated, setHydrated] = useState(false);
  const [errorByZone, setErrorByZone] = useState<Record<string, string>>({});
  const [activeZoneId, setActiveZoneId] = useState<string | null>(null);
  const [queuedZoneIds, setQueuedZoneIds] = useState<string[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const cacheEntriesRef = useRef<Record<string, StoredCacheEntry>>({});
  cacheEntriesRef.current = cacheEntries;

  // Hydrate from localStorage on mount (client-side only)
  useEffect(() => {
    const stored = readStorageCache();
    cacheEntriesRef.current = stored;
    setCacheEntries(stored);
    setHydrated(true);
  }, []);

  // Periodic check every minute so tabs left open > 1 hour refresh automatically
  useEffect(() => {
    const interval = setInterval(() => {
      setRefreshTick((t) => t + 1);
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Stable key for the current set of visible zones
  const visibleZonesKey = useMemo(
    () => visibleZones.map((z) => z.id).join(','),
    [visibleZones]
  );

  // Staggered sequential fetch queue for visible zones missing fresh cache
  useEffect(() => {
    if (!hydrated) return;

    const now = Date.now();
    const zonesToFetch = visibleZones.filter(
      (zone) => !isEntryFresh(cacheEntriesRef.current[zone.id], now)
    );

    if (zonesToFetch.length === 0) {
      setActiveZoneId(null);
      setQueuedZoneIds([]);
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;

    let cancelled = false;

    async function runQueue() {
      const pendingIds = zonesToFetch.map((z) => z.id);
      setQueuedZoneIds(pendingIds);

      for (let i = 0; i < zonesToFetch.length; i++) {
        if (cancelled || signal.aborted) break;

        const zone = zonesToFetch[i];
        setActiveZoneId(zone.id);
        setQueuedZoneIds(pendingIds.slice(i + 1));

        let delayAfterMs = CACHE_HIT_DELAY_MS;

        try {
          const res = await fetch(`/api/clima?zoneId=${encodeURIComponent(zone.id)}`, {
            signal,
          });

          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }

          const cacheHeader = res.headers.get('X-Weather-Cache');
          const data = (await res.json()) as WeatherData;

          if (cancelled || signal.aborted) break;

          const entry: StoredCacheEntry = {
            data,
            storedAt: Date.now(),
          };

          const nextCache = {
            ...cacheEntriesRef.current,
            [zone.id]: entry,
          };
          cacheEntriesRef.current = nextCache;
          setCacheEntries(nextCache);
          writeStorageCache(nextCache);

          setErrorByZone((prev) => {
            if (!prev[zone.id]) return prev;
            const copy = { ...prev };
            delete copy[zone.id];
            return copy;
          });

          const wasCacheHit = data.cached === true || cacheHeader === 'HIT' || cacheHeader === 'STALE';
          if (wasCacheHit) {
            delayAfterMs = CACHE_HIT_DELAY_MS;
          } else if (zone.windguruSpotId) {
            delayAfterMs = WINDGURU_MISS_DELAY_MS;
          } else {
            delayAfterMs = OPEN_METEO_MISS_DELAY_MS;
          }
        } catch (err: unknown) {
          if (cancelled || signal.aborted) break;
          console.error(`Error loading weather for ${zone.nombre}:`, err);

          // If we have expired cached data, keep showing it instead of an error state
          if (!cacheEntriesRef.current[zone.id]) {
            setErrorByZone((prev) => ({
              ...prev,
              [zone.id]: 'No se pudo cargar el clima',
            }));
          }
          delayAfterMs = WINDGURU_MISS_DELAY_MS;
        }

        // Wait safe interval before fetching next zone
        if (i < zonesToFetch.length - 1 && !cancelled && !signal.aborted) {
          try {
            await sleep(delayAfterMs, signal);
          } catch {
            break;
          }
        }
      }

      if (!cancelled) {
        setActiveZoneId(null);
        setQueuedZoneIds([]);
      }
    }

    runQueue();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, visibleZonesKey, refreshTick]);

  const weatherByZone = useMemo(() => {
    const map: Record<string, WeatherData> = {};
    Object.entries(cacheEntries).forEach(([id, entry]) => {
      map[id] = entry.data;
    });
    return map;
  }, [cacheEntries]);

  const queuedSet = useMemo(() => new Set(queuedZoneIds), [queuedZoneIds]);

  const isSyncing = activeZoneId !== null || queuedZoneIds.length > 0;

  const syncProgress = useMemo(() => {
    const total = visibleZones.length;
    const loaded = visibleZones.filter((z) => Boolean(weatherByZone[z.id])).length;
    return { loaded, total };
  }, [visibleZones, weatherByZone]);

  // Compute latest updatedAt timestamp among visible loaded zones (fallback: any loaded zone)
  const { lastUpdatedAt, nextUpdateAt } = useMemo(() => {
    const visibleTimestamps = visibleZones
      .map((z) => weatherByZone[z.id]?.current.updatedAt)
      .filter((t): t is string => Boolean(t))
      .map((t) => new Date(t).getTime())
      .filter((ms) => !Number.isNaN(ms));

    const allTimestamps =
      visibleTimestamps.length > 0
        ? visibleTimestamps
        : Object.values(weatherByZone)
            .map((w) => new Date(w.current.updatedAt).getTime())
            .filter((ms) => !Number.isNaN(ms));

    if (allTimestamps.length === 0) {
      return { lastUpdatedAt: null, nextUpdateAt: null };
    }

    const latestMs = Math.max(...allTimestamps);
    const oldestVisibleMs = Math.min(...allTimestamps);

    return {
      lastUpdatedAt: new Date(latestMs).toISOString(),
      nextUpdateAt: new Date(oldestVisibleMs + CLIENT_CACHE_TTL_MS).toISOString(),
    };
  }, [visibleZones, weatherByZone]);

  return {
    hydrated,
    weatherByZone,
    errorByZone,
    activeZoneId,
    queuedSet,
    isSyncing,
    syncProgress,
    lastUpdatedAt,
    nextUpdateAt,
  };
}
