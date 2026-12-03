export type CabCategoryKey =
  | 'bike'
  | 'auto'
  | 'compact'
  | 'economy_sedan'
  | 'economy_suv';

export interface CabEstimateOption {
  category: CabCategoryKey;
  label: string;
  etaMinutes: number;
  minFare: number;
  maxFare: number;
  uberUrl: string;
  olaUrl: string;
}

export interface CabPoint {
  name: string;
  lat: number;
  lng: number;
}

/**
 * Uber Universal Deep Link (no API keys needed).
 * Requires dropoff[nickname] or dropoff[formatted_address] so Uber locks drop-off coords.
 */
export function buildUberDeepLink(pickup: CabPoint, dropoff: CabPoint): string {
  const params = new URLSearchParams({
    action: 'setPickup',
    'pickup[latitude]': pickup.lat.toFixed(6),
    'pickup[longitude]': pickup.lng.toFixed(6),
    'pickup[nickname]': pickup.name,
    'dropoff[latitude]': dropoff.lat.toFixed(6),
    'dropoff[longitude]': dropoff.lng.toFixed(6),
    'dropoff[nickname]': dropoff.name,
  });
  return `https://m.uber.com/ul/?${params.toString()}`;
}

/**
 * Ola Web & App Redirect Link with vehicle category.
 * Supported categories: bike, auto, compact, economy_sedan, economy_suv
 */
export function buildOlaDeepLink(
  pickup: CabPoint,
  dropoff: CabPoint,
  category: CabCategoryKey
): string {
  const params = new URLSearchParams({
    lat: pickup.lat.toFixed(6),
    lng: pickup.lng.toFixed(6),
    drop_lat: dropoff.lat.toFixed(6),
    drop_lng: dropoff.lng.toFixed(6),
    category,
  });
  return `https://book.olacabs.com/?${params.toString()}`;
}

const PUNE_CAB_TARIFFS: Record<
  CabCategoryKey,
  { label: string; base: number; perKm: number; minFloor: number; etaBoost: number }
> = {
  bike: { label: 'Bike', base: 18, perKm: 7, minFloor: 20, etaBoost: 2 },
  auto: { label: 'Auto', base: 25, perKm: 13.5, minFloor: 30, etaBoost: 2 },
  compact: { label: 'Mini Cab', base: 45, perKm: 16, minFloor: 65, etaBoost: 4 },
  economy_sedan: { label: 'Sedan', base: 55, perKm: 19, minFloor: 85, etaBoost: 5 },
  economy_suv: { label: 'SUV', base: 75, perKm: 24, minFloor: 120, etaBoost: 6 },
};

export function estimateCabOptions(
  pickup: CabPoint,
  dropoff: CabPoint,
  distanceKm: number
): CabEstimateOption[] {
  const km = Math.max(0.4, distanceKm);
  const uberUrl = buildUberDeepLink(pickup, dropoff);

  return (Object.keys(PUNE_CAB_TARIFFS) as CabCategoryKey[]).map((category) => {
    const tariff = PUNE_CAB_TARIFFS[category];
    const raw = Math.max(tariff.minFloor, tariff.base + km * tariff.perKm);
    const minFare = Math.round(raw / 5) * 5;
    const maxFare = minFare + Math.max(10, Math.round((raw * 0.22) / 5) * 5);

    return {
      category,
      label: tariff.label,
      etaMinutes: tariff.etaBoost + (km > 3 ? 2 : 0),
      minFare,
      maxFare,
      uberUrl,
      olaUrl: buildOlaDeepLink(pickup, dropoff, category),
    };
  });
}

export function haversineKmBetweenPoints(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const c =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Number((2 * R * Math.atan2(Math.sqrt(c), Math.sqrt(1 - c))).toFixed(2));
}
