import { NextRequest, NextResponse } from 'next/server';
import {
  WEATHER_CACHE_TTL_SECONDS,
  getWeatherForZone,
  resolveClimbingZone,
} from '@/lib/weatherService';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const zoneId = searchParams.get('zoneId');
  const spotId = searchParams.get('spotId');
  const lat = searchParams.get('lat');
  const lon = searchParams.get('lon');

  // Strict whitelist validation: only allow known zones defined in CLIMBING_ZONES
  // Prevents abuse as an open proxy against Windguru or Open-Meteo.
  const zone = resolveClimbingZone({ zoneId, spotId, lat, lon });
  if (!zone) {
    return NextResponse.json(
      { error: 'Zona de escalada no válida o no registrada' },
      { status: 400 }
    );
  }

  try {
    const data = await getWeatherForZone(zone);
    const cacheStatus = data.stale ? 'STALE' : data.cached ? 'HIT' : 'MISS';

    return NextResponse.json(data, {
      headers: {
        // 1-hour shared CDN cache + 30-min stale-while-revalidate + 2-hour stale-if-error
        'Cache-Control': `public, max-age=300, s-maxage=${WEATHER_CACHE_TTL_SECONDS}, stale-while-revalidate=1800, stale-if-error=7200`,
        'X-Weather-Cache': cacheStatus,
        'X-Weather-Source': data.source,
      },
    });
  } catch (err: unknown) {
    console.error(`[API /api/clima] Error fetching weather for zone ${zone.id}:`, err);
    const message = err instanceof Error ? err.message : 'Error interno al consultar el clima';
    return NextResponse.json(
      { error: message },
      {
        status: 502,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }
}
