import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Crosshair, LocateFixed, Loader2 } from 'lucide-react';
import {
  PUNE_METRO_STATIONS,
  haversineKm,
  type ComputedRoute,
  type MetroStation,
} from '../data/puneMetro';
import LeafletOsmMap from './LeafletOsmMap';
import { safeFetchJson } from '../lib/http';

export interface MapPoint {
  name: string;
  lat: number;
  lng: number;
  walkMinutes?: number;
  accessMode?: 'WALKING' | 'DRIVING';
  distanceKm?: number;
}

export interface MapDisambiguationCandidate {
  id: string;
  name: string;
  areaLabel: string;
  lat: number;
  lng: number;
  nearestStation: MetroStation;
  distanceToStationKm: number;
  accessMode: 'WALKING' | 'DRIVING';
  minutesToStation: number;
}

export interface RouteAccessStep {
  instruction: string;
  distanceMeters: number;
  durationMinutes: number;
  maneuverType: string;
  modifier?: string;
  roadName?: string;
}

export interface LegMetric {
  distanceKm: number;
  minutes: number;
  mode: 'WALKING' | 'DRIVING';
  viaRoad?: string;
  steps?: RouteAccessStep[];
}

export interface RouteLegMetrics {
  access?: LegMetric;
  exit?: LegMetric;
}

interface PuneMetroMapProps {
  selectedOriginId: string;
  activeRoute: ComputedRoute | null;
  originLandmark?: MapPoint | null;
  landmark?: MapPoint | null;
  userCoords?: { lat: number; lng: number } | null;
  disambiguationCandidates?: MapDisambiguationCandidate[];
  highlightedCandidateId?: string | null;
  onSelectCandidate?: (candidateId: string) => void;
  onSelectStation?: (station: MetroStation) => void;
  onLocateMe?: () => void;
  isLocating?: boolean;
  onLegMetrics?: (metrics: RouteLegMetrics) => void;
  quotaExceeded?: boolean;
  onQuotaExceeded?: () => void;
  accessModeOverride?: 'WALKING' | 'DRIVING' | null;
  focusAccessNonce?: number;
  isWalkNavActive?: boolean;
}

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

interface PolylineHandle {
  setMap: (map: unknown | null) => void;
  setOptions?: (opts: Record<string, unknown>) => void;
}

function formatShortStationName(name: string): string {
  return name
    .replace(' (Budhwar Peth)', '')
    .replace(' (SNDT)', '')
    .replace('Chhatrapati ', '');
}

const GOOGLE_ROUTE_CACHE = new Map<
  string,
  {
    path: Array<{ lat: number; lng: number }>;
    distanceKm: number;
    minutes: number;
    viaRoad?: string;
    steps: RouteAccessStep[];
  }
>();

const STREET_FALLBACK_IN_FLIGHT = new Map<
  string,
  Promise<{
    path: Array<{ lat: number; lng: number }>;
    distanceKm: number;
    minutes: number;
    viaRoad?: string;
    steps: RouteAccessStep[];
  } | null>
>();

let routesApiCooldownUntil = 0;

async function fetchStreetFallbackForGoogle(
  routeKey: string,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  mode: 'WALKING' | 'DRIVING',
  destLabel: string
) {
  const cached = GOOGLE_ROUTE_CACHE.get(routeKey);
  if (cached) return cached;

  const existing = STREET_FALLBACK_IN_FLIGHT.get(routeKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const params = new URLSearchParams({
        fromLat: from.lat.toFixed(5),
        fromLng: from.lng.toFixed(5),
        toLat: to.lat.toFixed(5),
        toLng: to.lng.toFixed(5),
        mode,
        destLabel,
      });
      const { ok, data } = await safeFetchJson<{
        coords?: [number, number][];
        distanceKm?: number;
        minutes?: number;
        viaRoad?: string;
        steps?: RouteAccessStep[];
      }>(`/api/street-route?${params.toString()}`);

      if (!ok || !data || !Array.isArray(data.coords) || data.coords.length < 2) {
        return null;
      }

      const result = {
        path: data.coords.map(([lat, lng]) => ({ lat, lng })),
        distanceKm: Number(data.distanceKm ?? 0),
        minutes: Math.max(1, Number(data.minutes ?? 1)),
        viaRoad: data.viaRoad,
        steps: Array.isArray(data.steps) ? data.steps : [],
      };
      if (GOOGLE_ROUTE_CACHE.size > 200) {
        const oldest = GOOGLE_ROUTE_CACHE.keys().next().value;
        if (oldest) GOOGLE_ROUTE_CACHE.delete(oldest);
      }
      GOOGLE_ROUTE_CACHE.set(routeKey, result);
      return result;
    } catch {
      return null;
    } finally {
      STREET_FALLBACK_IN_FLIGHT.delete(routeKey);
    }
  })();

  STREET_FALLBACK_IN_FLIGHT.set(routeKey, task);
  return task;
}

function RouteOverlays({
  route,
  selectedOriginId,
  originLandmark,
  landmark,
  userCoords,
  disambiguationCandidates,
  recenterNonce,
  accessModeOverride,
  focusAccessNonce,
  isWalkNavActive,
  onLegMetrics,
}: {
  route: ComputedRoute | null;
  selectedOriginId: string;
  originLandmark?: MapPoint | null;
  landmark?: MapPoint | null;
  userCoords?: { lat: number; lng: number } | null;
  disambiguationCandidates?: MapDisambiguationCandidate[];
  recenterNonce: number;
  accessModeOverride?: 'WALKING' | 'DRIVING' | null;
  focusAccessNonce?: number;
  isWalkNavActive?: boolean;
  onLegMetrics?: (metrics: RouteLegMetrics) => void;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const routesLib = useMapsLibrary('routes');
  const metroPolylinesRef = useRef<PolylineHandle[]>([]);
  const accessPolylinesRef = useRef<PolylineHandle[]>([]);
  const walkPolylinesRef = useRef<PolylineHandle[]>([]);
  const lastRecenterNonceRef = useRef<number>(recenterNonce);

  const effectiveOriginStart = useMemo(() => {
    if (originLandmark) return originLandmark;
    if (userCoords) {
      return { name: 'Your Current Location', lat: userCoords.lat, lng: userCoords.lng };
    }
    return null;
  }, [originLandmark, userCoords]);

  const idleNearestStation = useMemo(
    () =>
      PUNE_METRO_STATIONS.find((s) => s.id === selectedOriginId) ??
      PUNE_METRO_STATIONS.find((s) => s.id === 'vanaz')!,
    [selectedOriginId]
  );

  // Draw Metro lines + Disambiguation bounds + Fit viewport cleanly
  useEffect(() => {
    if (!map || !mapsLib || !coreLib) return;

    metroPolylinesRef.current.forEach((p) => p.setMap(null));
    metroPolylinesRef.current = [];

    const bounds = new coreLib.LatLngBounds();

    // Disambiguation mode: frame all candidate places + user GPS location
    if (!route && disambiguationCandidates && disambiguationCandidates.length > 0) {
      const purple = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('PURPLE')).sort(
        (a, b) => (a.orderPurple ?? 0) - (b.orderPurple ?? 0)
      );
      const aqua = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('AQUA')).sort(
        (a, b) => (a.orderAqua ?? 0) - (b.orderAqua ?? 0)
      );

      metroPolylinesRef.current.push(
        new mapsLib.Polyline({
          path: purple.map((s) => ({ lat: s.lat, lng: s.lng })),
          strokeColor: '#7C3AED',
          strokeOpacity: 0.4,
          strokeWeight: 4,
          map,
        }),
        new mapsLib.Polyline({
          path: aqua.map((s) => ({ lat: s.lat, lng: s.lng })),
          strokeColor: '#06B6D4',
          strokeOpacity: 0.4,
          strokeWeight: 4,
          map,
        })
      );

      disambiguationCandidates.forEach((c) => {
        bounds.extend({ lat: c.lat, lng: c.lng });
        bounds.extend({ lat: c.nearestStation.lat, lng: c.nearestStation.lng });
      });
      if (userCoords) {
        bounds.extend({ lat: userCoords.lat, lng: userCoords.lng });
      }
      map.fitBounds(bounds, { top: 72, right: 56, bottom: 72, left: 56 });
    } else if (route && route.stops.length >= 2) {
      // Active route: draw dimmed full network in background, then crisp cased active corridor on top
      const purpleAll = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('PURPLE')).sort(
        (a, b) => (a.orderPurple ?? 0) - (b.orderPurple ?? 0)
      );
      const aquaAll = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('AQUA')).sort(
        (a, b) => (a.orderAqua ?? 0) - (b.orderAqua ?? 0)
      );

      metroPolylinesRef.current.push(
        new mapsLib.Polyline({
          path: purpleAll.map((s) => ({ lat: s.lat, lng: s.lng })),
          strokeColor: '#7C3AED',
          strokeOpacity: 0.22,
          strokeWeight: 3,
          map,
        }),
        new mapsLib.Polyline({
          path: aquaAll.map((s) => ({ lat: s.lat, lng: s.lng })),
          strokeColor: '#06B6D4',
          strokeOpacity: 0.22,
          strokeWeight: 3,
          map,
        })
      );

      // Uber/Ola-style dual-layer cased metro track per leg
      for (let i = 0; i < route.stops.length - 1; i++) {
        const a = route.stops[i];
        const b = route.stops[i + 1];
        const isPurple = a.lines.includes('PURPLE') && b.lines.includes('PURPLE');
        const path = [
          { lat: a.lat, lng: a.lng },
          { lat: b.lat, lng: b.lng },
        ];

        // Outer white casing
        metroPolylinesRef.current.push(
          new mapsLib.Polyline({
            path,
            strokeColor: '#FFFFFF',
            strokeOpacity: 0.95,
            strokeWeight: 10,
            zIndex: 4,
            map,
          })
        );
        // Inner line color
        metroPolylinesRef.current.push(
          new mapsLib.Polyline({
            path,
            strokeColor: isPurple ? '#7C3AED' : '#0891B2',
            strokeOpacity: 0.98,
            strokeWeight: 6,
            zIndex: 5,
            map,
          })
        );

        bounds.extend({ lat: a.lat, lng: a.lng });
        bounds.extend({ lat: b.lat, lng: b.lng });
      }

      if (effectiveOriginStart) {
        bounds.extend({ lat: effectiveOriginStart.lat, lng: effectiveOriginStart.lng });
      }
      if (landmark) {
        bounds.extend({ lat: landmark.lat, lng: landmark.lng });
      }
      const explicitFit = lastRecenterNonceRef.current !== recenterNonce;
      lastRecenterNonceRef.current = recenterNonce;
      if (!isWalkNavActive || explicitFit) {
        map.fitBounds(bounds, { top: 72, right: 56, bottom: 72, left: 56 });
      }
    } else {
      // Idle overview: render both Pune Metro lines + user GPS bounds if present
      const purple = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('PURPLE')).sort(
        (a, b) => (a.orderPurple ?? 0) - (b.orderPurple ?? 0)
      );
      const aqua = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('AQUA')).sort(
        (a, b) => (a.orderAqua ?? 0) - (b.orderAqua ?? 0)
      );

      metroPolylinesRef.current.push(
        new mapsLib.Polyline({
          path: purple.map((s) => ({ lat: s.lat, lng: s.lng })),
          strokeColor: '#7C3AED',
          strokeOpacity: 0.85,
          strokeWeight: 4.5,
          map,
        }),
        new mapsLib.Polyline({
          path: aqua.map((s) => ({ lat: s.lat, lng: s.lng })),
          strokeColor: '#06B6D4',
          strokeOpacity: 0.85,
          strokeWeight: 4.5,
          map,
        })
      );

      if (userCoords) {
        bounds.extend({ lat: userCoords.lat, lng: userCoords.lng });
        bounds.extend({ lat: idleNearestStation.lat, lng: idleNearestStation.lng });
        const explicitFit = lastRecenterNonceRef.current !== recenterNonce;
        lastRecenterNonceRef.current = recenterNonce;
        if (!isWalkNavActive || explicitFit) {
          map.fitBounds(bounds, { top: 80, right: 80, bottom: 80, left: 80 });
        }
      } else {
        lastRecenterNonceRef.current = recenterNonce;
      }
    }

    return () => {
      metroPolylinesRef.current.forEach((p) => p.setMap(null));
      metroPolylinesRef.current = [];
    };
  }, [
    map,
    mapsLib,
    coreLib,
    route,
    effectiveOriginStart,
    landmark,
    userCoords,
    idleNearestStation,
    disambiguationCandidates,
    recenterNonce,
    isWalkNavActive,
  ]);

  // Auto-zoom tightly to walking/access leg when Walk mode is active or focused
  useEffect(() => {
    if (!map || !coreLib || (!focusAccessNonce && !isWalkNavActive)) return;
    const targetStation = route ? route.origin : idleNearestStation;
    const startPt = route
      ? effectiveOriginStart
      : userCoords
        ? { name: 'Your Current Location', lat: userCoords.lat, lng: userCoords.lng }
        : null;
    if (!targetStation || !startPt) return;
    const walkBounds = new coreLib.LatLngBounds();
    walkBounds.extend({ lat: startPt.lat, lng: startPt.lng });
    walkBounds.extend({ lat: targetStation.lat, lng: targetStation.lng });
    map.fitBounds(walkBounds, { top: 64, right: 56, bottom: 64, left: 56 });
  }, [map, coreLib, focusAccessNonce, isWalkNavActive, route, effectiveOriginStart, userCoords, idleNearestStation]);

  // First-mile route: Your Current Location / Origin Landmark -> Boarding Metro Station
  // Works BOTH in active PREVIEW and in IDLE when live GPS is detected!
  useEffect(() => {
    accessPolylinesRef.current.forEach((p) => p.setMap(null));
    accessPolylinesRef.current = [];

    if (!map || !mapsLib) return;

    const targetStation = route ? route.origin : userCoords ? idleNearestStation : null;
    const startPt = route
      ? effectiveOriginStart
      : userCoords
        ? { name: 'Your Current Location', lat: userCoords.lat, lng: userCoords.lng }
        : null;

    if (!targetStation || !startPt) return;

    const straightKm = haversineKm(startPt.lat, startPt.lng, targetStation.lat, targetStation.lng);
    const preferredMode: 'WALKING' | 'DRIVING' =
      accessModeOverride ?? (straightKm > 1.2 ? 'DRIVING' : 'WALKING');
    let cancelled = false;

    const emitFallbackAccess = () => {
      if (cancelled || !onLegMetrics) return;
      const distKm = Number(straightKm.toFixed(2));
      const mins = Math.max(
        1,
        Math.round(preferredMode === 'WALKING' ? distKm * 12 : distKm * 3 + 2)
      );
      onLegMetrics({
        access: {
          distanceKm: distKm,
          minutes: mins,
          mode: preferredMode,
          steps: [
            {
              instruction: `Head toward ${targetStation.name} Metro Station`,
              distanceMeters: Math.round(distKm * 1000),
              durationMinutes: mins,
              maneuverType: 'depart',
            },
            {
              instruction: `Arrive at ${targetStation.name} Metro Station`,
              distanceMeters: 0,
              durationMinutes: 0,
              maneuverType: 'arrive',
            },
          ],
        },
      });
    };

    const drawCasedPath = (path: Array<{ lat: number; lng: number }>) => {
      if (cancelled || path.length < 2) return;
      accessPolylinesRef.current.forEach((p) => p.setMap(null));
      const casing = new mapsLib.Polyline({
        path,
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.95,
        strokeWeight: 9,
        zIndex: 6,
        map,
      });
      const core = new mapsLib.Polyline({
        path,
        strokeColor: '#059669',
        strokeOpacity: preferredMode === 'WALKING' ? 0 : 0.98,
        strokeWeight: 5,
        zIndex: 7,
        ...(preferredMode === 'WALKING'
          ? {
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 1,
                    strokeColor: '#059669',
                    scale: 3.5,
                  },
                  offset: '0',
                  repeat: '12px',
                },
              ],
            }
          : {}),
        map,
      });
      accessPolylinesRef.current = [casing, core];
      if (coreLib && isWalkNavActive) {
        const pathBounds = new coreLib.LatLngBounds();
        path.forEach((pt) => pathBounds.extend(pt));
        map.fitBounds(pathBounds, { top: 64, right: 56, bottom: 64, left: 56 });
      }
    };

    const drawStraightFallback = () => {
      if (cancelled) return;
      if (straightKm >= 0.02) {
        drawCasedPath([
          { lat: startPt.lat, lng: startPt.lng },
          { lat: targetStation.lat, lng: targetStation.lng },
        ]);
      }
      emitFallbackAccess();
    };

    const runStreetFallback = () => {
      fetchStreetFallbackForGoogle(
        routeKey,
        startPt,
        targetStation,
        preferredMode,
        `${targetStation.name} Metro`
      ).then((street) => {
        if (cancelled) return;
        if (!street || street.path.length < 2) {
          drawStraightFallback();
          return;
        }
        if (straightKm >= 0.02) {
          drawCasedPath(street.path);
        }
        if (onLegMetrics) {
          onLegMetrics({
            access: {
              distanceKm: street.distanceKm,
              minutes: street.minutes,
              mode: preferredMode,
              viaRoad: street.viaRoad,
              steps: street.steps,
            },
          });
        }
      });
    };

    const routeKey = `${preferredMode}:${startPt.lat.toFixed(4)},${startPt.lng.toFixed(4)}->${targetStation.lat.toFixed(4)},${targetStation.lng.toFixed(4)}`;
    const cachedRoute = GOOGLE_ROUTE_CACHE.get(routeKey);

    const routeCtor = (routesLib as any)?.Route;
    if (cachedRoute) {
      if (straightKm >= 0.02 && cachedRoute.path.length >= 2) {
        drawCasedPath(cachedRoute.path);
      }
      if (onLegMetrics) {
        onLegMetrics({
          access: {
            distanceKm: cachedRoute.distanceKm,
            minutes: cachedRoute.minutes,
            mode: preferredMode,
            viaRoad: cachedRoute.viaRoad,
            steps: cachedRoute.steps,
          },
        });
      }
    } else if (
      Date.now() < routesApiCooldownUntil ||
      !routesLib ||
      !routeCtor ||
      typeof routeCtor.computeRoutes !== 'function'
    ) {
      runStreetFallback();
    } else {
      routeCtor
        .computeRoutes({
          origin: { lat: startPt.lat, lng: startPt.lng },
          destination: { lat: targetStation.lat, lng: targetStation.lng },
          travelMode: preferredMode,
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
        })
        .then(({ routes }: { routes: any[] }) => {
          if (cancelled) return;
          if (!routes || routes.length === 0 || typeof routes[0].createPolylines !== 'function') {
            runStreetFallback();
            return;
          }
          const primary = routes[0];
          const casingLines = primary.createPolylines();
          const coreLines = primary.createPolylines();

          casingLines.forEach((poly: PolylineHandle) => {
            poly.setOptions?.({
              strokeColor: '#FFFFFF',
              strokeOpacity: 0.95,
              strokeWeight: 9,
              zIndex: 6,
            });
            poly.setMap(map);
          });

          coreLines.forEach((poly: PolylineHandle) => {
            if (preferredMode === 'WALKING') {
              poly.setOptions?.({
                strokeColor: '#059669',
                strokeOpacity: 0,
                strokeWeight: 5,
                zIndex: 7,
                icons: [
                  {
                    icon: {
                      path: 'M 0,-1 0,1',
                      strokeOpacity: 1,
                      strokeColor: '#059669',
                      scale: 3.5,
                    },
                    offset: '0',
                    repeat: '12px',
                  },
                ],
              });
            } else {
              poly.setOptions?.({
                strokeColor: '#059669',
                strokeOpacity: 0.98,
                strokeWeight: 5,
                zIndex: 7,
              });
            }
            poly.setMap(map);
          });

          accessPolylinesRef.current = [...casingLines, ...coreLines];

          if (onLegMetrics && primary.distanceMeters && primary.durationMillis) {
            const rawSteps: any[] = primary.legs?.[0]?.steps || [];
            const steps: RouteAccessStep[] = rawSteps
              .map((s) => {
                const instr = s?.navigationInstruction?.instructions || '';
                const dMeters = Math.round(s?.distanceMeters || 0);
                const dMins = Math.max(1, Math.round((s?.staticDurationMillis || 60000) / 60000));
                return {
                  instruction: String(instr || `Continue toward ${targetStation.name} Metro`),
                  distanceMeters: dMeters,
                  durationMinutes: dMins,
                  maneuverType: String(s?.navigationInstruction?.maneuver || 'continue').toLowerCase(),
                };
              })
              .filter((s) => s.instruction.length > 0);

            const finalSteps =
              steps.length > 0
                ? steps
                : [
                    {
                      instruction: `Head toward ${targetStation.name} Metro Station`,
                      distanceMeters: Math.round(primary.distanceMeters),
                      durationMinutes: Math.max(1, Math.round(primary.durationMillis / 60000)),
                      maneuverType: 'depart',
                    },
                  ];
            const distKmVal = Number((primary.distanceMeters / 1000).toFixed(2));
            const minsVal = Math.max(1, Math.round(primary.durationMillis / 60000));
            const rawPath: Array<{ lat: number; lng: number }> = Array.isArray(primary.path)
              ? primary.path.map((pt: any) => ({
                  lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
                  lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
                }))
              : [];
            if (rawPath.length >= 2) {
              GOOGLE_ROUTE_CACHE.set(routeKey, {
                path: rawPath,
                distanceKm: distKmVal,
                minutes: minsVal,
                steps: finalSteps,
              });
            }

            onLegMetrics({
              access: {
                distanceKm: distKmVal,
                minutes: minsVal,
                mode: preferredMode,
                steps: finalSteps,
              },
            });
          }
        })
        .catch((err: any) => {
          const msg = String(err?.message || err || '');
          if (
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('PERMISSION_DENIED') ||
            msg.includes('429') ||
            msg.includes('403')
          ) {
            routesApiCooldownUntil = Date.now() + 5 * 60 * 1000;
          }
          runStreetFallback();
        });
    }

    return () => {
      cancelled = true;
      accessPolylinesRef.current.forEach((p) => p.setMap(null));
      accessPolylinesRef.current = [];
    };
  }, [
    map,
    mapsLib,
    coreLib,
    routesLib,
    route,
    effectiveOriginStart,
    userCoords,
    idleNearestStation,
    accessModeOverride,
    isWalkNavActive,
    onLegMetrics,
  ]);

  // Last-mile route: Destination Metro Station -> Destination Landmark/Place
  useEffect(() => {
    walkPolylinesRef.current.forEach((p) => p.setMap(null));
    walkPolylinesRef.current = [];

    if (!map || !mapsLib || !route || !landmark) return;

    const dest = route.destination;
    const straightKm = haversineKm(dest.lat, dest.lng, landmark.lat, landmark.lng);
    if (straightKm < 0.03) return;

    const preferredMode: 'WALKING' | 'DRIVING' = straightKm > 1.2 ? 'DRIVING' : 'WALKING';
    let cancelled = false;

    const drawCasedExitPath = (path: Array<{ lat: number; lng: number }>) => {
      if (cancelled || path.length < 2) return;
      walkPolylinesRef.current.forEach((p) => p.setMap(null));
      const casing = new mapsLib.Polyline({
        path,
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.95,
        strokeWeight: 9,
        zIndex: 6,
        map,
      });
      const core = new mapsLib.Polyline({
        path,
        strokeColor: '#E11D48',
        strokeOpacity: preferredMode === 'WALKING' ? 0 : 0.95,
        strokeWeight: 5,
        zIndex: 7,
        ...(preferredMode === 'WALKING'
          ? {
              icons: [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 1,
                    strokeColor: '#E11D48',
                    scale: 3.5,
                  },
                  offset: '0',
                  repeat: '12px',
                },
              ],
            }
          : {}),
        map,
      });
      walkPolylinesRef.current = [casing, core];
    };

    const drawStraightFallback = () => {
      if (cancelled) return;
      drawCasedExitPath([
        { lat: dest.lat, lng: dest.lng },
        { lat: landmark.lat, lng: landmark.lng },
      ]);
    };

    const exitKey = `EXIT:${preferredMode}:${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}->${landmark.lat.toFixed(4)},${landmark.lng.toFixed(4)}`;
    const cachedExit = GOOGLE_ROUTE_CACHE.get(exitKey);

    const runExitStreetFallback = () => {
      fetchStreetFallbackForGoogle(exitKey, dest, landmark, preferredMode, landmark.name).then(
        (street) => {
          if (cancelled) return;
          if (!street || street.path.length < 2) {
            drawStraightFallback();
            return;
          }
          drawCasedExitPath(street.path);
          if (onLegMetrics) {
            onLegMetrics({
              exit: {
                distanceKm: street.distanceKm,
                minutes: street.minutes,
                mode: preferredMode,
              },
            });
          }
        }
      );
    };

    const routeCtor = (routesLib as any)?.Route;
    if (cachedExit) {
      drawCasedExitPath(cachedExit.path);
      if (onLegMetrics) {
        onLegMetrics({
          exit: {
            distanceKm: cachedExit.distanceKm,
            minutes: cachedExit.minutes,
            mode: preferredMode,
          },
        });
      }
    } else if (
      Date.now() < routesApiCooldownUntil ||
      !routesLib ||
      !routeCtor ||
      typeof routeCtor.computeRoutes !== 'function'
    ) {
      runExitStreetFallback();
    } else {
      routeCtor
        .computeRoutes({
          origin: { lat: dest.lat, lng: dest.lng },
          destination: { lat: landmark.lat, lng: landmark.lng },
          travelMode: preferredMode,
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        })
        .then(({ routes }: { routes: any[] }) => {
          if (cancelled) return;
          if (!routes || routes.length === 0 || typeof routes[0].createPolylines !== 'function') {
            runExitStreetFallback();
            return;
          }
          const primaryRoute = routes[0];
          const casingLines = primaryRoute.createPolylines();
          const coreLines = primaryRoute.createPolylines();

          casingLines.forEach((poly: PolylineHandle) => {
            poly.setOptions?.({
              strokeColor: '#FFFFFF',
              strokeOpacity: 0.95,
              strokeWeight: 9,
              zIndex: 6,
            });
            poly.setMap(map);
          });

          coreLines.forEach((poly: PolylineHandle) => {
            if (preferredMode === 'WALKING') {
              poly.setOptions?.({
                strokeColor: '#E11D48',
                strokeOpacity: 0,
                strokeWeight: 5,
                zIndex: 7,
                icons: [
                  {
                    icon: {
                      path: 'M 0,-1 0,1',
                      strokeOpacity: 1,
                      strokeColor: '#E11D48',
                      scale: 3.5,
                    },
                    offset: '0',
                    repeat: '12px',
                  },
                ],
              });
            } else {
              poly.setOptions?.({
                strokeColor: '#E11D48',
                strokeOpacity: 0.95,
                strokeWeight: 5,
                zIndex: 7,
              });
            }
            poly.setMap(map);
          });

          walkPolylinesRef.current = [...casingLines, ...coreLines];

          if (primaryRoute.distanceMeters && primaryRoute.durationMillis) {
            const distKmVal = Number((primaryRoute.distanceMeters / 1000).toFixed(2));
            const minsVal = Math.max(1, Math.round(primaryRoute.durationMillis / 60000));
            const rawPath: Array<{ lat: number; lng: number }> = Array.isArray(primaryRoute.path)
              ? primaryRoute.path.map((pt: any) => ({
                  lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
                  lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
                }))
              : [];
            if (rawPath.length >= 2) {
              GOOGLE_ROUTE_CACHE.set(exitKey, {
                path: rawPath,
                distanceKm: distKmVal,
                minutes: minsVal,
                steps: [],
              });
            }
            if (onLegMetrics) {
              onLegMetrics({
                exit: {
                  distanceKm: distKmVal,
                  minutes: minsVal,
                  mode: preferredMode,
                },
              });
            }
          }
        })
        .catch((err: any) => {
          const msg = String(err?.message || err || '');
          if (
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('PERMISSION_DENIED') ||
            msg.includes('429') ||
            msg.includes('403')
          ) {
            routesApiCooldownUntil = Date.now() + 5 * 60 * 1000;
          }
          runExitStreetFallback();
        });
    }

    return () => {
      cancelled = true;
      walkPolylinesRef.current.forEach((p) => p.setMap(null));
      walkPolylinesRef.current = [];
    };
  }, [map, mapsLib, routesLib, route, landmark, onLegMetrics]);

  return null;
}

export default function PuneMetroMap({
  selectedOriginId,
  activeRoute,
  originLandmark,
  landmark,
  userCoords,
  disambiguationCandidates,
  highlightedCandidateId,
  onSelectCandidate,
  onSelectStation,
  onLocateMe,
  isLocating,
  onLegMetrics,
  quotaExceeded,
  onQuotaExceeded,
  accessModeOverride,
  focusAccessNonce,
  isWalkNavActive,
}: PuneMetroMapProps) {
  const canUseGoogleMaps = Boolean(MAPS_API_KEY) && !quotaExceeded;
  const [recenterNonce, setRecenterNonce] = useState(0);

  const startPoint =
    originLandmark ||
    (userCoords
      ? { name: 'Your Current Location', lat: userCoords.lat, lng: userCoords.lng }
      : null);

  const originStation = useMemo(
    () =>
      PUNE_METRO_STATIONS.find((s) => s.id === selectedOriginId) ??
      PUNE_METRO_STATIONS.find((s) => s.id === 'vanaz')!,
    [selectedOriginId]
  );

  const mapCenter = useMemo(() => {
    if (activeRoute) {
      return {
        lat: (activeRoute.origin.lat + activeRoute.destination.lat) / 2,
        lng: (activeRoute.origin.lng + activeRoute.destination.lng) / 2,
      };
    }
    if (userCoords) {
      return userCoords;
    }
    return { lat: 18.5269, lng: 73.858 }; // Central Pune / Civil Court Interchange
  }, [activeRoute, userCoords]);

  const handleMetrics = useCallback(
    (m: RouteLegMetrics) => {
      onLegMetrics?.(m);
    },
    [onLegMetrics]
  );

  const usingOsmFallback = !canUseGoogleMaps;

  return (
    <div className="relative z-0 isolate w-full h-full min-h-[340px]">
      {/* Bottom-Right Floating Map Controls (GPS + Fit Route) */}
      <div
        className={`absolute right-3 z-20 flex flex-col gap-2 ${
          usingOsmFallback ? 'bottom-7' : 'bottom-3'
        }`}
      >
        {onLocateMe && (
          <button
            type="button"
            onClick={onLocateMe}
            disabled={isLocating}
            title="Use my current GPS location"
            className="min-h-[40px] px-3 rounded-xl bg-white/95 hover:bg-white text-slate-900 border border-slate-200 shadow-md text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            {isLocating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
            ) : (
              <LocateFixed
                className={`w-3.5 h-3.5 ${userCoords ? 'text-emerald-600' : 'text-slate-600'}`}
              />
            )}
            {userCoords ? 'GPS Active' : 'Locate Me'}
          </button>
        )}
        {(activeRoute || (disambiguationCandidates && disambiguationCandidates.length > 0)) && (
          <button
            type="button"
            onClick={() => setRecenterNonce((n) => n + 1)}
            title="Recenter route"
            className="min-h-[36px] px-3 rounded-xl bg-white/95 hover:bg-white text-slate-700 border border-slate-200 shadow-md text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <Crosshair className="w-3.5 h-3.5" />
            Fit Route
          </button>
        )}
      </div>

      {/* Compact Color Legend on Active Route */}
      {activeRoute && (
        <div className="absolute bottom-3 left-3 z-20 bg-white/95 backdrop-blur border border-slate-200 rounded-xl px-3 py-1.5 shadow-md flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-700 pointer-events-none">
          {startPoint && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-full bg-emerald-600 inline-block" />
              Pickup Access
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-1 rounded-full bg-violet-600 inline-block" />
            Metro Track
          </span>
          {landmark && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-1 rounded-full bg-rose-600 inline-block" />
              Last-Mile
            </span>
          )}
        </div>
      )}

      {canUseGoogleMaps ? (
        <div className="relative z-0 isolate w-full h-full min-h-[340px] rounded-2xl overflow-hidden border border-slate-200 shadow-sm">
          <APIProvider
            apiKey={MAPS_API_KEY}
            language="en"
            region="IN"
            onError={() => onQuotaExceeded?.()}
          >
            <GoogleMap
              defaultCenter={mapCenter}
              defaultZoom={12.5}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              disableDefaultUI={false}
              streetViewControl={false}
              mapTypeControl={false}
              fullscreenControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              style={{ width: '100%', height: '100%', minHeight: '340px' }}
            >
              <RouteOverlays
                route={activeRoute}
                selectedOriginId={selectedOriginId}
                originLandmark={originLandmark}
                landmark={landmark}
                userCoords={userCoords}
                disambiguationCandidates={disambiguationCandidates}
                recenterNonce={recenterNonce}
                accessModeOverride={accessModeOverride}
                focusAccessNonce={focusAccessNonce}
                isWalkNavActive={isWalkNavActive}
                onLegMetrics={handleMetrics}
              />

              {/* Disambiguation Mode: Numbered Option Pins */}
              {!activeRoute &&
                disambiguationCandidates &&
                disambiguationCandidates.length > 0 &&
                disambiguationCandidates.map((cand, idx) => {
                  const isHighlighted = highlightedCandidateId === cand.id;
                  return (
                    <AdvancedMarker
                      key={cand.id}
                      position={{ lat: cand.lat, lng: cand.lng }}
                      title={cand.name}
                      zIndex={isHighlighted ? 30 : 20}
                      onClick={() => onSelectCandidate?.(cand.id)}
                    >
                      <div
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 shadow-lg cursor-pointer transition-transform ${
                          isHighlighted
                            ? 'bg-violet-600 text-white border-white scale-110'
                            : 'bg-slate-900 text-white border-white hover:scale-105'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full bg-white text-slate-900 text-[10px] font-bold flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span className="text-[11px] font-semibold max-w-[140px] truncate">
                          {cand.name}
                        </span>
                      </div>
                    </AdvancedMarker>
                  );
                })}

              {/* Idle: Station Dots + Nearest Highlight + Live GPS Halo */}
              {!activeRoute &&
                (!disambiguationCandidates || disambiguationCandidates.length === 0) &&
                PUNE_METRO_STATIONS.map((station) => {
                  const isSelected = station.id === originStation.id;
                  const bg = isSelected
                    ? '#0F172A'
                    : station.interchange
                      ? '#4F46E5'
                      : station.line === 'PURPLE'
                        ? '#7C3AED'
                        : '#0891B2';
                  return (
                    <AdvancedMarker
                      key={station.id}
                      position={{ lat: station.lat, lng: station.lng }}
                      title={`${station.name} Metro Station`}
                      zIndex={isSelected || station.interchange ? 15 : 5}
                      onClick={() => onSelectStation?.(station)}
                    >
                      {isSelected ? (
                        <div className="flex flex-col items-center">
                          <div className="px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5">
                            {userCoords ? 'Nearest · ' : ''}
                            {formatShortStationName(station.name)}
                          </div>
                          <div className="w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-white shadow" />
                        </div>
                      ) : (
                        <div
                          className={`rounded-full border-2 border-white shadow-sm cursor-pointer transition-transform hover:scale-125 ${
                            station.interchange ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'
                          }`}
                          style={{ backgroundColor: bg }}
                        />
                      )}
                    </AdvancedMarker>
                  );
                })}

              {/* Live GPS Marker (Idle or Disambiguation) */}
              {!activeRoute && userCoords && (
                <AdvancedMarker
                  position={{ lat: userCoords.lat, lng: userCoords.lng }}
                  title="Your Current Location"
                  zIndex={25}
                >
                  <div className="flex flex-col items-center">
                    <div className="px-2 py-0.5 rounded-md bg-emerald-700 text-white text-[10px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5">
                      Your Location
                    </div>
                    <div className="relative flex items-center justify-center">
                      <span className="absolute w-7 h-7 rounded-full bg-emerald-500/30 animate-ping" />
                      <span className="relative w-3.5 h-3.5 rounded-full bg-emerald-600 border-2 border-white shadow" />
                    </div>
                  </div>
                </AdvancedMarker>
              )}

              {/* Active Route Uber/Ola Callout Pins + Intermediate Stop Nodes */}
              {activeRoute && (
                <>
                  {/* Intermediate Metro Stops along highlighted route */}
                  {activeRoute.stops.slice(1, -1).map((stop) => {
                    if (activeRoute.interchange && stop.id === activeRoute.interchange.id) {
                      return null;
                    }
                    const borderColor = stop.lines.includes('PURPLE') ? '#7C3AED' : '#0891B2';
                    return (
                      <AdvancedMarker
                        key={`stop-${stop.id}`}
                        position={{ lat: stop.lat, lng: stop.lng }}
                        title={stop.name}
                        zIndex={10}
                      >
                        <div
                          className="w-2.5 h-2.5 rounded-full bg-white shadow"
                          style={{ border: `2.5px solid ${borderColor}` }}
                        />
                      </AdvancedMarker>
                    );
                  })}

                  {/* Start Point (Your Current Location or Origin Landmark) */}
                  {startPoint && (
                    <AdvancedMarker
                      position={{ lat: startPoint.lat, lng: startPoint.lng }}
                      title={startPoint.name}
                      zIndex={26}
                    >
                      <div className="flex flex-col items-center">
                        <div className="px-2.5 py-0.5 rounded-md bg-emerald-700 text-white text-[11px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5">
                          {startPoint.name}
                        </div>
                        <div className="relative flex items-center justify-center">
                          <span className="absolute w-7 h-7 rounded-full bg-emerald-500/30 animate-ping" />
                          <span className="relative w-3.5 h-3.5 rounded-full bg-emerald-600 border-2 border-white shadow" />
                        </div>
                      </div>
                    </AdvancedMarker>
                  )}

                  {/* Board Metro Station */}
                  <AdvancedMarker
                    position={{ lat: activeRoute.origin.lat, lng: activeRoute.origin.lng }}
                    title={`Board Metro: ${activeRoute.origin.name}`}
                    zIndex={22}
                  >
                    <div className="flex flex-col items-center">
                      <div className="px-2.5 py-0.5 rounded-md bg-slate-900 text-white text-[11px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5">
                        Board · {formatShortStationName(activeRoute.origin.name)}
                      </div>
                      <div className="w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-white shadow" />
                    </div>
                  </AdvancedMarker>

                  {/* Interchange */}
                  {activeRoute.interchange && (
                    <AdvancedMarker
                      position={{
                        lat: activeRoute.interchange.lat,
                        lng: activeRoute.interchange.lng,
                      }}
                      title={`Interchange: ${activeRoute.interchange.name}`}
                      zIndex={21}
                    >
                      <div className="flex flex-col items-center">
                        <div className="px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5">
                          Transfer · {formatShortStationName(activeRoute.interchange.name)}
                        </div>
                        <div className="w-3.5 h-3.5 rotate-45 bg-indigo-600 border-2 border-white shadow" />
                      </div>
                    </AdvancedMarker>
                  )}

                  {/* Exit Metro Station */}
                  <AdvancedMarker
                    position={{
                      lat: activeRoute.destination.lat,
                      lng: activeRoute.destination.lng,
                    }}
                    title={`Exit Metro: ${activeRoute.destination.name}`}
                    zIndex={22}
                  >
                    <div className="flex flex-col items-center">
                      <div className="px-2.5 py-0.5 rounded-md bg-violet-700 text-white text-[11px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5">
                        {landmark ? 'Exit · ' : 'Arrive · '}
                        {formatShortStationName(activeRoute.destination.name)}
                      </div>
                      <div className="w-3.5 h-3.5 rounded-full bg-violet-700 border-2 border-white shadow" />
                    </div>
                  </AdvancedMarker>

                  {/* Final Destination Place */}
                  {landmark && (
                    <AdvancedMarker
                      position={{ lat: landmark.lat, lng: landmark.lng }}
                      title={landmark.name}
                      zIndex={27}
                    >
                      <div className="flex flex-col items-center">
                        <div className="px-2.5 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5">
                          {landmark.name}
                        </div>
                        <div className="w-3.5 h-3.5 rounded-sm bg-rose-600 border-2 border-white shadow" />
                      </div>
                    </AdvancedMarker>
                  )}
                </>
              )}
            </GoogleMap>
          </APIProvider>
        </div>
      ) : (
        <LeafletOsmMap
          selectedOriginId={selectedOriginId}
          activeRoute={activeRoute}
          originLandmark={originLandmark}
          landmark={landmark}
          userCoords={userCoords}
          disambiguationCandidates={disambiguationCandidates}
          highlightedCandidateId={highlightedCandidateId}
          onSelectCandidate={onSelectCandidate}
          onSelectStation={onSelectStation}
          onLegMetrics={handleMetrics}
          recenterNonce={recenterNonce}
          accessModeOverride={accessModeOverride}
          focusAccessNonce={focusAccessNonce}
          isWalkNavActive={isWalkNavActive}
        />
      )}
    </div>
  );
}
