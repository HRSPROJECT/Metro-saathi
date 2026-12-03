import {
  PUNE_LANDMARKS,
  PUNE_METRO_STATIONS,
  findNearestStation,
  getStationByNameOrId,
  haversineKm,
  type MetroStation,
} from '../src/data/puneMetro.ts';
import { searchPunePlacesWithWebGrounding } from './gemini.ts';

export interface GeocodeMatchResult {
  placeId?: string;
  landmarkName: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  nearestStation: MetroStation;
  distanceToStationKm: number;
  accessMode: 'WALKING' | 'DRIVING';
  minutesToStation: number;
  source: 'places_api' | 'google_geocoding' | 'pune_directory' | 'web_search';
  quotaExceeded?: boolean;
  webSources?: Array<{ title: string; uri: string }>;
}

export interface DisambiguationCandidate {
  id: string;
  placeId?: string;
  name: string;
  formattedAddress: string;
  areaLabel: string;
  categoryLabel?: string;
  lat: number;
  lng: number;
  nearestStation: MetroStation;
  distanceToStationKm: number;
  accessMode: 'WALKING' | 'DRIVING';
  minutesToStation: number;
  source: 'places_api' | 'google_geocoding' | 'web_search';
}

export type ResolveLocationResult =
  | {
      status: 'RESOLVED';
      match: GeocodeMatchResult;
      quotaExceeded?: boolean;
    }
  | {
      status: 'AMBIGUOUS';
      query: string;
      candidates: DisambiguationCandidate[];
      webSources: Array<{ title: string; uri: string }>;
      quotaExceeded?: boolean;
    }
  | {
      status: 'NOT_FOUND';
      query: string;
      webSources: Array<{ title: string; uri: string }>;
      quotaExceeded?: boolean;
    };

function isInPuneMetroRegion(lat: number, lng: number): boolean {
  return lat >= 18.35 && lat <= 18.72 && lng >= 73.65 && lng <= 74.05;
}

function estimateAccessToStation(distanceKm: number): {
  accessMode: 'WALKING' | 'DRIVING';
  minutesToStation: number;
} {
  if (distanceKm <= 1.2) {
    return {
      accessMode: 'WALKING',
      minutesToStation: Math.max(2, Math.round(distanceKm * 12)),
    };
  }
  return {
    accessMode: 'DRIVING',
    minutesToStation: Math.max(4, Math.round(distanceKm * 2.8 + 2)),
  };
}

function extractAreaLabel(formattedAddress: string): string {
  const parts = formattedAddress
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/^\d{6}$/.test(p) && !/^india$/i.test(p) && !/^maharashtra$/i.test(p));
  if (parts.length >= 2) {
    return parts.slice(-3, -1).join(', ') || parts[0];
  }
  return parts[0] || 'Pune';
}

interface RawPlaceHit {
  placeId?: string;
  name: string;
  formattedAddress: string;
  categoryLabel?: string;
  lat: number;
  lng: number;
  source: 'places_api' | 'google_geocoding' | 'web_search';
}

async function searchPlacesTextApi(
  textQuery: string,
  pageSize = 6
): Promise<{ hits: RawPlaceHit[]; quotaExceeded: boolean }> {
  const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!mapsKey) {
    return { hits: [], quotaExceeded: false };
  }

  try {
    const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': mapsKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
      body: JSON.stringify({
        textQuery,
        pageSize,
        regionCode: 'IN',
        languageCode: 'en',
        locationBias: {
          rectangle: {
            low: { latitude: 18.4, longitude: 73.7 },
            high: { latitude: 18.68, longitude: 73.98 },
          },
        },
      }),
    });

    if (res.status === 429) {
      return { hits: [], quotaExceeded: true };
    }

    const data = (await res.json()) as {
      places?: Array<{
        id?: string;
        displayName?: { text?: string };
        formattedAddress?: string;
        primaryTypeDisplayName?: { text?: string };
        location?: { latitude?: number; longitude?: number };
      }>;
      error?: { status?: string };
    };

    if (data.error?.status === 'RESOURCE_EXHAUSTED') {
      return { hits: [], quotaExceeded: true };
    }

    const hits: RawPlaceHit[] = [];
    for (const p of data.places ?? []) {
      const lat = p.location?.latitude;
      const lng = p.location?.longitude;
      const name = p.displayName?.text?.trim();
      if (lat == null || lng == null || !name || !isInPuneMetroRegion(lat, lng)) continue;
      hits.push({
        placeId: p.id,
        name,
        formattedAddress: p.formattedAddress || `${name}, Pune, Maharashtra`,
        categoryLabel: p.primaryTypeDisplayName?.text,
        lat,
        lng,
        source: 'places_api',
      });
    }

    return { hits, quotaExceeded: false };
  } catch {
    return { hits: [], quotaExceeded: false };
  }
}

async function geocodeAddressV4(
  query: string
): Promise<{ hit: RawPlaceHit | null; quotaExceeded: boolean }> {
  const mapsKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (!mapsKey) {
    return { hit: null, quotaExceeded: false };
  }

  try {
    const addressStr = encodeURIComponent(query);
    const url = `https://geocode.googleapis.com/v4/geocode/address/${addressStr}?regionCode=in&locationBias.rectangle.low.latitude=18.40&locationBias.rectangle.low.longitude=73.70&locationBias.rectangle.high.latitude=18.68&locationBias.rectangle.high.longitude=73.98`;

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': mapsKey,
        'X-Goog-FieldMask': 'results.placeId,results.location,results.formattedAddress',
        'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
      },
    });

    if (res.status === 429) {
      return { hit: null, quotaExceeded: true };
    }

    const data = (await res.json()) as {
      results?: Array<{
        placeId?: string;
        formattedAddress?: string;
        location?: { latitude?: number; longitude?: number };
      }>;
      error?: { status?: string };
    };

    if (data.error?.status === 'RESOURCE_EXHAUSTED') {
      return { hit: null, quotaExceeded: true };
    }

    const first = data.results?.[0];
    if (
      first?.location?.latitude != null &&
      first?.location?.longitude != null &&
      isInPuneMetroRegion(first.location.latitude, first.location.longitude)
    ) {
      return {
        hit: {
          placeId: first.placeId,
          name: query.replace(/,\s*Pune.*$/i, '').trim(),
          formattedAddress: first.formattedAddress || `${query}, Pune`,
          lat: first.location.latitude,
          lng: first.location.longitude,
          source: 'google_geocoding',
        },
        quotaExceeded: false,
      };
    }
    return { hit: null, quotaExceeded: false };
  } catch {
    return { hit: null, quotaExceeded: false };
  }
}

function deduplicateHits(hits: RawPlaceHit[]): RawPlaceHit[] {
  const unique: RawPlaceHit[] = [];
  for (const hit of hits) {
    const tooClose = unique.some(
      (existing) => haversineKm(existing.lat, existing.lng, hit.lat, hit.lng) < 0.55
    );
    if (!tooClose) {
      unique.push(hit);
    }
  }
  return unique;
}

function isQueryQualifiedForTopHit(query: string, top: RawPlaceHit, second: RawPlaceHit): boolean {
  const stopWords = new Set(['pune', 'mall', 'metro', 'station', 'road', 'rd', 'the', 'of', 'in', 'at', 'near', 'to']);
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));

  if (tokens.length === 0) return false;

  const topText = `${top.name} ${top.formattedAddress}`.toLowerCase();
  const secondText = `${second.name} ${second.formattedAddress}`.toLowerCase();

  const topScore = tokens.filter((t) => topText.includes(t)).length;
  const secondScore = tokens.filter((t) => secondText.includes(t)).length;

  // Only treat as unambiguously qualified if the user named a distinguishing qualifier
  // present in the top hit (e.g. "marketcity" or "wakad" or "viman nagar") that is absent in #2.
  return topScore > secondScore && topScore === tokens.length;
}

function toCandidate(hit: RawPlaceHit, idx: number): DisambiguationCandidate {
  const nearest = findNearestStation(hit.lat, hit.lng);
  const distKm = Number(nearest.distanceKm.toFixed(2));
  const { accessMode, minutesToStation } = estimateAccessToStation(distKm);
  return {
    id: hit.placeId || `cand-${idx}-${hit.lat.toFixed(4)}-${hit.lng.toFixed(4)}`,
    placeId: hit.placeId,
    name: hit.name,
    formattedAddress: hit.formattedAddress,
    areaLabel: extractAreaLabel(hit.formattedAddress),
    categoryLabel: hit.categoryLabel,
    lat: hit.lat,
    lng: hit.lng,
    nearestStation: nearest.station,
    distanceToStationKm: distKm,
    accessMode,
    minutesToStation,
    source: hit.source,
  };
}

export async function resolvePuneLocation(query: string): Promise<ResolveLocationResult> {
  const cleaned = query.trim();
  const lower = cleaned.toLowerCase();

  // 1. Direct match against official Pune Metro stations & aliases (e.g. "Ramwadi", "ram wadi", "District Court", "PMC")
  const directStation = getStationByNameOrId(cleaned);
  if (directStation) {
    return {
      status: 'RESOLVED',
      match: {
        landmarkName: directStation.name,
        formattedAddress: `${directStation.name} Metro Station, Pune, Maharashtra`,
        lat: directStation.lat,
        lng: directStation.lng,
        nearestStation: directStation,
        distanceToStationKm: 0,
        accessMode: 'WALKING',
        minutesToStation: 0,
        source: 'pune_directory',
      },
    };
  }

  // 2. Curated unambiguous Pune landmarks
  const presetMatch = PUNE_LANDMARKS.find(
    (l) =>
      l.name.toLowerCase() === lower ||
      l.aliases.some((alias) => lower.includes(alias) || alias.includes(lower))
  );
  if (presetMatch) {
    const preferred =
      PUNE_METRO_STATIONS.find((s) => s.id === presetMatch.preferredStationId) ??
      findNearestStation(presetMatch.lat, presetMatch.lng).station;
    const dist = Number(findNearestStation(presetMatch.lat, presetMatch.lng).distanceKm.toFixed(2));
    const { accessMode, minutesToStation } = estimateAccessToStation(dist);
    const displayName =
      lower.includes('shaniwar wada') || lower.includes('शनिवारवाडा')
        ? 'Shaniwar Wada'
        : presetMatch.name;

    return {
      status: 'RESOLVED',
      match: {
        landmarkName: displayName,
        formattedAddress: `${displayName} (${presetMatch.areaLabel}), Pune, Maharashtra`,
        lat: presetMatch.lat,
        lng: presetMatch.lng,
        nearestStation: preferred,
        distanceToStationKm: dist,
        accessMode,
        minutesToStation,
        source: 'pune_directory',
      },
    };
  }

  // 3. Google Places API (New) Text Search biased to Pune
  const placesRes = await searchPlacesTextApi(`${cleaned} Pune`, 6);
  let quotaExceeded = placesRes.quotaExceeded;
  let distinctHits = deduplicateHits(placesRes.hits);
  let webSources: Array<{ title: string; uri: string }> = [];

  // 4. Web Search Grounding via Gemini + googleSearch when Places finds 0 or only 1 hit
  //    (helps fix typos like "phoneix mall" or discover multi-branch places like Phoenix Marketcity vs Wakad)
  if (distinctHits.length < 2) {
    try {
      const webRes = await searchPunePlacesWithWebGrounding(cleaned);
      webSources = webRes.webSources;

      if (webRes.candidates.length > 0) {
        const resolvedFromWeb: RawPlaceHit[] = [];
        for (const hint of webRes.candidates.slice(0, 4)) {
          const placeCheck = await searchPlacesTextApi(hint.searchQuery, 1);
          if (placeCheck.quotaExceeded) quotaExceeded = true;
          if (placeCheck.hits.length > 0) {
            resolvedFromWeb.push({
              ...placeCheck.hits[0],
              source: 'web_search',
            });
          } else {
            const geoCheck = await geocodeAddressV4(hint.searchQuery);
            if (geoCheck.quotaExceeded) quotaExceeded = true;
            if (geoCheck.hit) {
              resolvedFromWeb.push({
                ...geoCheck.hit,
                name: hint.name,
                source: 'web_search',
              });
            }
          }
        }

        if (resolvedFromWeb.length > 0) {
          distinctHits = deduplicateHits([...distinctHits, ...resolvedFromWeb]);
        }
      }
    } catch {
      // Proceed with whatever Places/Geocoding hits we have
    }
  }

  // 5. Fallback to Geocoding API v4 for street addresses / neighborhoods
  if (distinctHits.length === 0) {
    const geoRes = await geocodeAddressV4(`${cleaned}, Pune, Maharashtra, India`);
    if (geoRes.quotaExceeded) quotaExceeded = true;
    if (geoRes.hit) {
      distinctHits = [geoRes.hit];
    }
  }

  if (distinctHits.length >= 2) {
    const [top, second] = distinctHits;
    if (!isQueryQualifiedForTopHit(cleaned, top, second)) {
      return {
        status: 'AMBIGUOUS',
        query: cleaned,
        candidates: distinctHits.slice(0, 4).map(toCandidate),
        webSources,
        quotaExceeded,
      };
    }
  }

  if (distinctHits.length >= 1) {
    const chosen = distinctHits[0];
    const nearest = findNearestStation(chosen.lat, chosen.lng);
    const dist = Number(nearest.distanceKm.toFixed(2));
    const { accessMode, minutesToStation } = estimateAccessToStation(dist);
    return {
      status: 'RESOLVED',
      quotaExceeded,
      match: {
        placeId: chosen.placeId,
        landmarkName: chosen.name,
        formattedAddress: chosen.formattedAddress,
        lat: chosen.lat,
        lng: chosen.lng,
        nearestStation: nearest.station,
        distanceToStationKm: dist,
        accessMode,
        minutesToStation,
        source: chosen.source,
        quotaExceeded,
        webSources: webSources.length > 0 ? webSources : undefined,
      },
    };
  }

  return {
    status: 'NOT_FOUND',
    query: cleaned,
    webSources,
    quotaExceeded,
  };
}

export async function geocodePuneLandmark(query: string): Promise<GeocodeMatchResult> {
  const res = await resolvePuneLocation(query);
  if (res.status === 'RESOLVED') {
    return res.match;
  }
  if (res.status === 'AMBIGUOUS' && res.candidates.length > 0) {
    const first = res.candidates[0];
    return {
      placeId: first.placeId,
      landmarkName: first.name,
      formattedAddress: first.formattedAddress,
      lat: first.lat,
      lng: first.lng,
      nearestStation: first.nearestStation,
      distanceToStationKm: first.distanceToStationKm,
      accessMode: first.accessMode,
      minutesToStation: first.minutesToStation,
      source: first.source,
      quotaExceeded: res.quotaExceeded,
      webSources: res.webSources,
    };
  }

  const pmc = PUNE_METRO_STATIONS.find((s) => s.id === 'pmc-bhavan')!;
  return {
    landmarkName: query.trim(),
    formattedAddress: `${query.trim()}, Pune, Maharashtra`,
    lat: pmc.lat,
    lng: pmc.lng,
    nearestStation: pmc,
    distanceToStationKm: 0,
    accessMode: 'WALKING',
    minutesToStation: 2,
    source: 'pune_directory',
    quotaExceeded: res.quotaExceeded,
  };
}
