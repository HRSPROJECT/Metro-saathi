import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APIProvider,
  AdvancedMarker,
  Map as GoogleMap,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { Crosshair, Layers, LocateFixed, Loader2, MapPin } from 'lucide-react';
import {
  PUNE_METRO_STATIONS,
  haversineKm,
  type ComputedRoute,
  type MetroStation,
} from '../data/puneMetro';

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

export interface LegMetric {
  distanceKm: number;
  minutes: number;
  mode: 'WALKING' | 'DRIVING';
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

function RouteOverlays({
  route,
  selectedOriginId,
  originLandmark,
  landmark,
  userCoords,
  disambiguationCandidates,
  recenterNonce,
  onLegMetrics,
  onQuotaExceeded,
}: {
  route: ComputedRoute | null;
  selectedOriginId: string;
  originLandmark?: MapPoint | null;
  landmark?: MapPoint | null;
  userCoords?: { lat: number; lng: number } | null;
  disambiguationCandidates?: MapDisambiguationCandidate[];
  recenterNonce: number;
  onLegMetrics?: (metrics: RouteLegMetrics) => void;
  onQuotaExceeded?: () => void;
}) {
  const map = useMap();
  const mapsLib = useMapsLibrary('maps');
  const coreLib = useMapsLibrary('core');
  const routesLib = useMapsLibrary('routes');
  const metroPolylinesRef = useRef<PolylineHandle[]>([]);
  const accessPolylinesRef = useRef<PolylineHandle[]>([]);
  const walkPolylinesRef = useRef<PolylineHandle[]>([]);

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
      map.fitBounds(bounds, { top: 72, right: 56, bottom: 72, left: 56 });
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
        map.fitBounds(bounds, { top: 80, right: 80, bottom: 80, left: 80 });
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
  ]);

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
    if (straightKm < 0.03) return;

    const preferredMode: 'WALKING' | 'DRIVING' = straightKm > 1.2 ? 'DRIVING' : 'WALKING';
    let cancelled = false;

    const drawCasedFallback = () => {
      if (cancelled) return;
      const path = [
        { lat: startPt.lat, lng: startPt.lng },
        { lat: targetStation.lat, lng: targetStation.lng },
      ];
      const casing = new mapsLib.Polyline({
        path,
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.9,
        strokeWeight: 8,
        zIndex: 6,
        map,
      });
      const core = new mapsLib.Polyline({
        path,
        strokeColor: '#059669',
        strokeOpacity: 0.95,
        strokeWeight: 4.5,
        zIndex: 7,
        map,
      });
      accessPolylinesRef.current = [casing, core];
    };

    const routeCtor = (routesLib as any)?.Route;
    if (!routesLib || !routeCtor || typeof routeCtor.computeRoutes !== 'function') {
      drawCasedFallback();
    } else {
      routeCtor
        .computeRoutes({
          origin: { lat: startPt.lat, lng: startPt.lng },
          destination: { lat: targetStation.lat, lng: targetStation.lng },
          travelMode: preferredMode,
          fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
        })
        .then(({ routes }: { routes: any[] }) => {
          if (cancelled) return;
          if (!routes || routes.length === 0 || typeof routes[0].createPolylines !== 'function') {
            drawCasedFallback();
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

          if (route && onLegMetrics && primary.distanceMeters && primary.durationMillis) {
            onLegMetrics({
              access: {
                distanceKm: Number((primary.distanceMeters / 1000).toFixed(2)),
                minutes: Math.max(1, Math.round(primary.durationMillis / 60000)),
                mode: preferredMode,
              },
            });
          }
        })
        .catch((err: any) => {
          const msg = String(err?.message || err || '');
          if (
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('429')
          ) {
            onQuotaExceeded?.();
          }
          drawCasedFallback();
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
    routesLib,
    route,
    effectiveOriginStart,
    userCoords,
    idleNearestStation,
    onLegMetrics,
    onQuotaExceeded,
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

    const drawCasedFallback = () => {
      if (cancelled) return;
      const path = [
        { lat: dest.lat, lng: dest.lng },
        { lat: landmark.lat, lng: landmark.lng },
      ];
      const casing = new mapsLib.Polyline({
        path,
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.9,
        strokeWeight: 8,
        zIndex: 6,
        map,
      });
      const core = new mapsLib.Polyline({
        path,
        strokeColor: '#E11D48',
        strokeOpacity: 0.95,
        strokeWeight: 4.5,
        zIndex: 7,
        map,
      });
      walkPolylinesRef.current = [casing, core];
    };

    const routeCtor = (routesLib as any)?.Route;
    if (!routesLib || !routeCtor || typeof routeCtor.computeRoutes !== 'function') {
      drawCasedFallback();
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
            drawCasedFallback();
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

          if (onLegMetrics && primaryRoute.distanceMeters && primaryRoute.durationMillis) {
            onLegMetrics({
              exit: {
                distanceKm: Number((primaryRoute.distanceMeters / 1000).toFixed(2)),
                minutes: Math.max(1, Math.round(primaryRoute.durationMillis / 60000)),
                mode: preferredMode,
              },
            });
          }
        })
        .catch((err: any) => {
          const msg = String(err?.message || err || '');
          if (
            msg.includes('RESOURCE_EXHAUSTED') ||
            msg.includes('OVER_QUERY_LIMIT') ||
            msg.includes('429')
          ) {
            onQuotaExceeded?.();
          }
          drawCasedFallback();
        });
    }

    return () => {
      cancelled = true;
      walkPolylinesRef.current.forEach((p) => p.setMap(null));
      walkPolylinesRef.current = [];
    };
  }, [map, mapsLib, routesLib, route, landmark, onLegMetrics, onQuotaExceeded]);

  return null;
}

function InteractiveSvgSchematic({
  selectedOriginId,
  activeRoute,
  originLandmark,
  landmark,
  userCoords,
  onSelectStation,
}: Omit<
  PuneMetroMapProps,
  'quotaExceeded' | 'onQuotaExceeded' | 'onLocateMe' | 'isLocating' | 'onLegMetrics'
>) {
  const [hoveredStation, setHoveredStation] = useState<MetroStation | null>(null);
  const startPoint =
    originLandmark ||
    (userCoords
      ? { name: 'Your Current Location', lat: userCoords.lat, lng: userCoords.lng }
      : null);

  const purpleStations = useMemo(
    () =>
      PUNE_METRO_STATIONS.filter((s) => s.lines.includes('PURPLE')).sort(
        (a, b) => (a.orderPurple ?? 0) - (b.orderPurple ?? 0)
      ),
    []
  );

  const aquaStations = useMemo(
    () =>
      PUNE_METRO_STATIONS.filter((s) => s.lines.includes('AQUA')).sort(
        (a, b) => (a.orderAqua ?? 0) - (b.orderAqua ?? 0)
      ),
    []
  );

  const activeStopIds = useMemo(() => {
    const ids: Record<string, boolean> = {};
    if (activeRoute) {
      activeRoute.stops.forEach((s) => {
        ids[s.id] = true;
      });
    }
    return ids;
  }, [activeRoute]);

  const purplePath = purpleStations.map((s) => `${s.svgX},${s.svgY}`).join(' ');
  const aquaPath = aquaStations.map((s) => `${s.svgX},${s.svgY}`).join(' ');

  return (
    <div className="relative w-full h-full min-h-[320px] bg-slate-50 rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 px-1">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
            <span className="w-3 h-1 rounded-full bg-violet-600 inline-block" />
            Purple Line (PCMC – Swargate)
          </span>
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
            <span className="w-3 h-1 rounded-full bg-cyan-500 inline-block" />
            Aqua Line (Vanaz – Ramwadi)
          </span>
        </div>
        <span className="text-slate-500">
          {hoveredStation
            ? `${hoveredStation.name} · ${hoveredStation.marathiName}`
            : 'Tap any station node'}
        </span>
      </div>

      <svg
        viewBox="0 0 900 470"
        className="w-full h-full max-h-[340px] select-none"
        role="img"
        aria-label="Pune Metro Purple and Aqua Line Schematic Map"
      >
        <path
          d="M 40 315 Q 240 245 450 285 T 870 225"
          fill="none"
          stroke="#E0F2FE"
          strokeWidth="16"
          strokeLinecap="round"
        />

        <polyline
          points={purplePath}
          fill="none"
          stroke="#7C3AED"
          strokeOpacity={activeRoute ? 0.25 : 0.85}
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        <polyline
          points={aquaPath}
          fill="none"
          stroke="#06B6D4"
          strokeOpacity={activeRoute ? 0.25 : 0.85}
          strokeWidth="6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {activeRoute && activeRoute.stops.length >= 2 && (
          <polyline
            points={activeRoute.stops.map((s) => `${s.svgX},${s.svgY}`).join(' ')}
            fill="none"
            stroke="#0F172A"
            strokeWidth="8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {activeRoute &&
          activeRoute.stops.slice(0, -1).map((stop, idx) => {
            const next = activeRoute.stops[idx + 1];
            const isPurple = stop.lines.includes('PURPLE') && next.lines.includes('PURPLE');
            return (
              <line
                key={`${stop.id}-${next.id}`}
                x1={stop.svgX}
                y1={stop.svgY}
                x2={next.svgX}
                y2={next.svgY}
                stroke={isPurple ? '#7C3AED' : '#06B6D4'}
                strokeWidth="5"
                strokeLinecap="round"
              />
            );
          })}

        {PUNE_METRO_STATIONS.map((station) => {
          const isOrigin = activeRoute
            ? activeRoute.origin.id === station.id
            : selectedOriginId === station.id;
          const isDest = activeRoute?.destination.id === station.id;
          const isInterchange = station.interchange;
          const isInRoute = activeStopIds[station.id];
          const isPurpleOnly = station.line === 'PURPLE';
          const strokeColor = isOrigin
            ? '#0F172A'
            : isDest
              ? '#7C3AED'
              : isPurpleOnly
                ? '#7C3AED'
                : '#06B6D4';

          const showLabel =
            isOrigin ||
            isDest ||
            isInterchange ||
            station.id === 'pcmc-bhavan' ||
            station.id === 'swargate' ||
            station.id === 'vanaz' ||
            station.id === 'ramwadi' ||
            station.id === 'deccan-gymkhana' ||
            station.id === 'pmc-bhavan' ||
            station.id === 'pune-railway-station' ||
            station.id === 'shivaji-nagar' ||
            station.id === 'kasba-peth';

          return (
            <g
              key={station.id}
              className="cursor-pointer"
              onClick={() => onSelectStation?.(station)}
              onMouseEnter={() => setHoveredStation(station)}
              onMouseLeave={() => setHoveredStation(null)}
            >
              <circle cx={station.svgX} cy={station.svgY} r={14} fill="transparent" />
              <circle
                cx={station.svgX}
                cy={station.svgY}
                r={isInterchange ? 9 : isOrigin || isDest ? 8 : 5.5}
                fill={isOrigin || isDest ? strokeColor : '#FFFFFF'}
                stroke={strokeColor}
                strokeWidth={isInRoute || isInterchange ? 3 : 2.5}
                opacity={!activeRoute || isInRoute || isInterchange ? 1 : 0.45}
              />
              {showLabel && (
                <text
                  x={station.svgX + (station.line === 'PURPLE' ? 12 : 0)}
                  y={station.svgY + (station.line === 'PURPLE' ? 4 : -13)}
                  textAnchor={station.line === 'PURPLE' ? 'start' : 'middle'}
                  className="text-[10px] font-medium fill-slate-700 pointer-events-none"
                  style={{ fontFamily: 'var(--font-sans)' }}
                >
                  {formatShortStationName(station.name)}
                </text>
              )}
            </g>
          );
        })}

        {activeRoute &&
          startPoint &&
          haversineKm(activeRoute.origin.lat, activeRoute.origin.lng, startPoint.lat, startPoint.lng) >=
            0.03 && (
            <g
              transform={`translate(${Math.max(40, activeRoute.origin.svgX - 36)}, ${Math.min(435, activeRoute.origin.svgY + 46)})`}
            >
              <line
                x1={36}
                y1={-46}
                x2={0}
                y2={0}
                stroke="#059669"
                strokeWidth="3"
                strokeDasharray="5 3"
              />
              <circle cx={0} cy={0} r={7} fill="#059669" stroke="#FFFFFF" strokeWidth="2" />
              <text
                x={12}
                y={4}
                className="text-[11px] font-semibold fill-emerald-800"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {startPoint.name} → {formatShortStationName(activeRoute.origin.name)}
              </text>
            </g>
          )}

        {activeRoute && landmark && (
          <g
            transform={`translate(${activeRoute.destination.svgX + 26}, ${activeRoute.destination.svgY + 34})`}
          >
            <line
              x1={-26}
              y1={-34}
              x2={0}
              y2={0}
              stroke="#E11D48"
              strokeWidth="2.5"
              strokeDasharray="4 3"
            />
            <circle cx={0} cy={0} r={6} fill="#E11D48" />
            <text
              x={10}
              y={4}
              className="text-[11px] font-semibold fill-slate-900"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {landmark.name}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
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
}: PuneMetroMapProps) {
  const canUseGoogleMaps = Boolean(MAPS_API_KEY) && !quotaExceeded;
  const [preferSchematic, setPreferSchematic] = useState(!canUseGoogleMaps);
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

  const showingLiveMap = canUseGoogleMaps && !preferSchematic;

  return (
    <div className="relative w-full h-full min-h-[340px]">
      {canUseGoogleMaps && (
        <div className="absolute top-3 right-3 z-10 flex items-center bg-white/95 backdrop-blur border border-slate-200 rounded-lg p-1 shadow-sm">
          <button
            type="button"
            onClick={() => setPreferSchematic(false)}
            className={`min-h-[34px] px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              showingLiveMap
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            Live Map
          </button>
          <button
            type="button"
            onClick={() => setPreferSchematic(true)}
            className={`min-h-[34px] px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
              !showingLiveMap
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Schematic
          </button>
        </div>
      )}

      {/* Uber/Ola-style Bottom-Right Floating Map Controls */}
      {showingLiveMap && (
        <div className="absolute bottom-3 right-3 z-10 flex flex-col gap-2">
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
      )}

      {/* Compact Color Legend on Active Route */}
      {showingLiveMap && activeRoute && (
        <div className="absolute bottom-3 left-3 z-10 bg-white/95 backdrop-blur border border-slate-200 rounded-xl px-3 py-1.5 shadow-md flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-700 pointer-events-none">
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

      {showingLiveMap ? (
        <div className="w-full h-full min-h-[340px] rounded-xl overflow-hidden border border-slate-200">
          <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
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
                onLegMetrics={handleMetrics}
                onQuotaExceeded={onQuotaExceeded}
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
        <InteractiveSvgSchematic
          selectedOriginId={selectedOriginId}
          activeRoute={activeRoute}
          originLandmark={originLandmark}
          landmark={landmark}
          userCoords={userCoords}
          onSelectStation={onSelectStation}
        />
      )}
    </div>
  );
}
