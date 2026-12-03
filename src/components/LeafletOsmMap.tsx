import React, { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  PUNE_METRO_STATIONS,
  haversineKm,
  type ComputedRoute,
  type MetroStation,
} from '../data/puneMetro';
import type {
  MapDisambiguationCandidate,
  MapPoint,
  RouteLegMetrics,
} from './PuneMetroMap';
import { safeReadJson } from '../lib/http';

interface LeafletOsmMapProps {
  selectedOriginId: string;
  activeRoute: ComputedRoute | null;
  originLandmark?: MapPoint | null;
  landmark?: MapPoint | null;
  userCoords?: { lat: number; lng: number } | null;
  disambiguationCandidates?: MapDisambiguationCandidate[];
  highlightedCandidateId?: string | null;
  onSelectCandidate?: (candidateId: string) => void;
  onSelectStation?: (station: MetroStation) => void;
  onLegMetrics?: (metrics: RouteLegMetrics) => void;
  recenterNonce: number;
  accessModeOverride?: 'WALKING' | 'DRIVING' | null;
  focusAccessNonce?: number;
  isWalkNavActive?: boolean;
}

function formatShortStationName(name: string): string {
  return name
    .replace(' (Budhwar Peth)', '')
    .replace(' (SNDT)', '')
    .replace('Chhatrapati ', '');
}

function makeCalloutElement(
  label: string,
  badgeClass: string,
  dotClass: string,
  pulse = false
): HTMLDivElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'flex flex-col items-center -translate-x-1/2 -translate-y-full pointer-events-auto';

  const badge = document.createElement('div');
  badge.className = `px-2 py-0.5 rounded-md text-[10px] font-semibold shadow-md border border-white whitespace-nowrap mb-0.5 ${badgeClass}`;
  badge.textContent = label;
  wrapper.appendChild(badge);

  const dotWrap = document.createElement('div');
  dotWrap.className = 'relative flex items-center justify-center';
  if (pulse) {
    const halo = document.createElement('span');
    halo.className = 'absolute w-7 h-7 rounded-full bg-emerald-500/30 animate-ping';
    dotWrap.appendChild(halo);
  }
  const dot = document.createElement('span');
  dot.className = dotClass;
  dotWrap.appendChild(dot);
  wrapper.appendChild(dotWrap);

  return wrapper;
}

function makeCandidateElement(indexNum: number, name: string, isHighlighted: boolean): HTMLDivElement {
  const pill = document.createElement('div');
  pill.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 border-white shadow-lg cursor-pointer -translate-x-1/2 -translate-y-1/2 transition-transform ${
    isHighlighted
      ? 'bg-violet-600 text-white scale-110'
      : 'bg-slate-900 text-white hover:scale-105'
  }`;

  const numBadge = document.createElement('span');
  numBadge.className =
    'w-4 h-4 rounded-full bg-white text-slate-900 text-[10px] font-bold flex items-center justify-center shrink-0';
  numBadge.textContent = String(indexNum);

  const text = document.createElement('span');
  text.className = 'text-[11px] font-semibold max-w-[140px] truncate';
  text.textContent = name;

  pill.appendChild(numBadge);
  pill.appendChild(text);
  return pill;
}

function makeStationDotElement(colorClass: string, isInterchange: boolean): HTMLDivElement {
  const dot = document.createElement('div');
  dot.className = `rounded-full border-2 border-white shadow-sm cursor-pointer -translate-x-1/2 -translate-y-1/2 hover:scale-125 transition-transform ${colorClass} ${
    isInterchange ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'
  }`;
  return dot;
}

interface OsrmStepRaw {
  distance?: number;
  duration?: number;
  name?: string;
  maneuver?: {
    type?: string;
    modifier?: string;
    location?: [number, number];
  };
}

function formatOsrmInstruction(step: OsrmStepRaw, destName: string): string {
  const mType = step.maneuver?.type || 'continue';
  const mod = step.maneuver?.modifier ? step.maneuver.modifier.replace(/_/g, ' ') : '';
  const road = step.name && step.name.trim() ? ` on ${step.name.trim()}` : '';

  if (mType === 'depart') return `Head ${mod || 'forward'}${road}`;
  if (mType === 'arrive') return `Arrive at ${destName}`;
  if (mType === 'turn') return `Turn ${mod || 'ahead'}${road}`;
  if (mType === 'new name') return `Continue${road}`;
  if (mType === 'fork') return `Keep ${mod || 'straight'}${road}`;
  if (mType === 'roundabout' || mType === 'rotary') return `Take roundabout${road}`;
  if (mType === 'end of road') return `At end of road, turn ${mod || 'ahead'}${road}`;
  return `Continue ${mod}${road}`.trim();
}

async function fetchOsrmLeg(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  mode: 'WALKING' | 'DRIVING',
  destLabel = 'Metro Station'
): Promise<{
  coords: [number, number][];
  distanceKm: number;
  minutes: number;
  viaRoad?: string;
  steps: Array<{
    instruction: string;
    distanceMeters: number;
    durationMinutes: number;
    maneuverType: string;
    modifier?: string;
    roadName?: string;
  }>;
} | null> {
  const profile = mode === 'WALKING' ? 'foot' : 'driving';
  const url = `https://router.project-osrm.org/route/v1/${profile}/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=true`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
    if (!res.ok) return null;
    const data = await safeReadJson<{
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: Array<[number, number]> };
        legs?: Array<{ steps?: OsrmStepRaw[] }>;
      }>;
    }>(res);
    const r = data?.routes?.[0];
    const rawCoords = r?.geometry?.coordinates;
    if (!rawCoords || rawCoords.length < 2) return null;

    const rawSteps = r?.legs?.[0]?.steps || [];
    const parsedSteps = rawSteps.map((s) => {
      const distMeters = Math.max(0, Math.round(s.distance ?? 0));
      const durMins = Math.max(
        1,
        Math.round(mode === 'WALKING' ? (distMeters / 1000) * 12 : (s.duration ?? 60) / 60)
      );
      return {
        instruction: formatOsrmInstruction(s, destLabel),
        distanceMeters: distMeters,
        durationMinutes: durMins,
        maneuverType: s.maneuver?.type || 'continue',
        modifier: s.maneuver?.modifier,
        roadName: s.name?.trim() || undefined,
      };
    });

    const primaryRoad = parsedSteps.find((s) => s.roadName && s.roadName.length > 1)?.roadName;

    return {
      coords: rawCoords.map(([lng, lat]) => [lat, lng]),
      distanceKm: Number(
        ((r?.distance ?? 0) / 1000 || haversineKm(from.lat, from.lng, to.lat, to.lng)).toFixed(2)
      ),
      minutes: Math.max(
        1,
        Math.round(
          mode === 'WALKING'
            ? ((r?.distance ?? 0) / 1000) * 12
            : (r?.duration ?? 240) / 60
        )
      ),
      viaRoad: primaryRoad,
      steps: parsedSteps,
    };
  } catch {
    return null;
  }
}

export default function LeafletOsmMap({
  selectedOriginId,
  activeRoute,
  originLandmark,
  landmark,
  userCoords,
  disambiguationCandidates,
  highlightedCandidateId,
  onSelectCandidate,
  onSelectStation,
  onLegMetrics,
  recenterNonce,
  accessModeOverride,
  focusAccessNonce,
  isWalkNavActive,
}: LeafletOsmMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const trackLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const accessLayerRef = useRef<L.LayerGroup | null>(null);
  const exitLayerRef = useRef<L.LayerGroup | null>(null);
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

  // Initialize Leaflet Map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [18.5269, 73.858],
      zoom: 12.5,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    trackLayerRef.current = L.layerGroup().addTo(map);
    accessLayerRef.current = L.layerGroup().addTo(map);
    exitLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const ro = new ResizeObserver(() => {
      map.invalidateSize();
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
      trackLayerRef.current = null;
      accessLayerRef.current = null;
      exitLayerRef.current = null;
      markerLayerRef.current = null;
    };
  }, []);

  // Render Metro lines, station pins, disambiguation candidates, and route markers
  useEffect(() => {
    const map = mapRef.current;
    const trackLayer = trackLayerRef.current;
    const markerLayer = markerLayerRef.current;
    if (!map || !trackLayer || !markerLayer) return;

    trackLayer.clearLayers();
    markerLayer.clearLayers();

    const purpleAll = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('PURPLE')).sort(
      (a, b) => (a.orderPurple ?? 0) - (b.orderPurple ?? 0)
    );
    const aquaAll = PUNE_METRO_STATIONS.filter((s) => s.lines.includes('AQUA')).sort(
      (a, b) => (a.orderAqua ?? 0) - (b.orderAqua ?? 0)
    );

    const bounds = L.latLngBounds([]);

    if (!activeRoute && disambiguationCandidates && disambiguationCandidates.length > 0) {
      L.polyline(
        purpleAll.map((s) => [s.lat, s.lng] as [number, number]),
        { color: '#7C3AED', opacity: 0.35, weight: 3.5 }
      ).addTo(trackLayer);
      L.polyline(
        aquaAll.map((s) => [s.lat, s.lng] as [number, number]),
        { color: '#06B6D4', opacity: 0.35, weight: 3.5 }
      ).addTo(trackLayer);

      disambiguationCandidates.forEach((cand, idx) => {
        const isHighlighted = highlightedCandidateId === cand.id;
        const el = makeCandidateElement(idx + 1, cand.name, isHighlighted);
        const icon = L.divIcon({
          html: el,
          className: '',
          iconSize: [0, 0],
          iconAnchor: [0, 0],
        });
        const marker = L.marker([cand.lat, cand.lng], {
          icon,
          zIndexOffset: isHighlighted ? 400 : 250,
          title: cand.name,
        });
        marker.on('click', () => onSelectCandidate?.(cand.id));
        marker.addTo(markerLayer);

        bounds.extend([cand.lat, cand.lng]);
        bounds.extend([cand.nearestStation.lat, cand.nearestStation.lng]);
      });

      if (userCoords) {
        const gpsEl = makeCalloutElement(
          'Your Location',
          'bg-emerald-700 text-white',
          'relative w-3.5 h-3.5 rounded-full bg-emerald-600 border-2 border-white shadow',
          true
        );
        L.marker([userCoords.lat, userCoords.lng], {
          icon: L.divIcon({ html: gpsEl, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
          zIndexOffset: 300,
        }).addTo(markerLayer);
        bounds.extend([userCoords.lat, userCoords.lng]);
      }

      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [56, 56], maxZoom: 15 });
      }
      return;
    }

    if (activeRoute && activeRoute.stops.length >= 2) {
      L.polyline(
        purpleAll.map((s) => [s.lat, s.lng] as [number, number]),
        { color: '#7C3AED', opacity: 0.2, weight: 3 }
      ).addTo(trackLayer);
      L.polyline(
        aquaAll.map((s) => [s.lat, s.lng] as [number, number]),
        { color: '#06B6D4', opacity: 0.2, weight: 3 }
      ).addTo(trackLayer);

      // Dual-layer cased active metro corridor
      for (let i = 0; i < activeRoute.stops.length - 1; i++) {
        const a = activeRoute.stops[i];
        const b = activeRoute.stops[i + 1];
        const isPurple = a.lines.includes('PURPLE') && b.lines.includes('PURPLE');
        const seg: [number, number][] = [
          [a.lat, a.lng],
          [b.lat, b.lng],
        ];
        L.polyline(seg, { color: '#FFFFFF', opacity: 0.95, weight: 10 }).addTo(trackLayer);
        L.polyline(seg, {
          color: isPurple ? '#7C3AED' : '#0891B2',
          opacity: 0.98,
          weight: 6,
        }).addTo(trackLayer);

        bounds.extend([a.lat, a.lng]);
        bounds.extend([b.lat, b.lng]);
      }

      // Intermediate nodes
      activeRoute.stops.slice(1, -1).forEach((stop) => {
        if (activeRoute.interchange && stop.id === activeRoute.interchange.id) return;
        const dot = document.createElement('div');
        dot.className = `w-2.5 h-2.5 rounded-full bg-white border-2 shadow -translate-x-1/2 -translate-y-1/2 ${
          stop.lines.includes('PURPLE') ? 'border-violet-600' : 'border-cyan-600'
        }`;
        L.marker([stop.lat, stop.lng], {
          icon: L.divIcon({ html: dot, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
          title: stop.name,
        }).addTo(markerLayer);
      });

      if (effectiveOriginStart) {
        const el = makeCalloutElement(
          effectiveOriginStart.name,
          'bg-emerald-700 text-white',
          'relative w-3.5 h-3.5 rounded-full bg-emerald-600 border-2 border-white shadow',
          true
        );
        L.marker([effectiveOriginStart.lat, effectiveOriginStart.lng], {
          icon: L.divIcon({ html: el, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
          zIndexOffset: 350,
          title: effectiveOriginStart.name,
        }).addTo(markerLayer);
        bounds.extend([effectiveOriginStart.lat, effectiveOriginStart.lng]);
      }

      const boardEl = makeCalloutElement(
        `Board · ${formatShortStationName(activeRoute.origin.name)}`,
        'bg-slate-900 text-white',
        'w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-white shadow'
      );
      L.marker([activeRoute.origin.lat, activeRoute.origin.lng], {
        icon: L.divIcon({ html: boardEl, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
        zIndexOffset: 320,
      }).addTo(markerLayer);

      if (activeRoute.interchange) {
        const transferEl = makeCalloutElement(
          `Transfer · ${formatShortStationName(activeRoute.interchange.name)}`,
          'bg-indigo-600 text-white',
          'w-3.5 h-3.5 rotate-45 bg-indigo-600 border-2 border-white shadow'
        );
        L.marker([activeRoute.interchange.lat, activeRoute.interchange.lng], {
          icon: L.divIcon({ html: transferEl, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
          zIndexOffset: 310,
        }).addTo(markerLayer);
      }

      const exitEl = makeCalloutElement(
        `${landmark ? 'Exit · ' : 'Arrive · '}${formatShortStationName(activeRoute.destination.name)}`,
        'bg-violet-700 text-white',
        'w-3.5 h-3.5 rounded-full bg-violet-700 border-2 border-white shadow'
      );
      L.marker([activeRoute.destination.lat, activeRoute.destination.lng], {
        icon: L.divIcon({ html: exitEl, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
        zIndexOffset: 320,
      }).addTo(markerLayer);

      if (landmark) {
        const destEl = makeCalloutElement(
          landmark.name,
          'bg-rose-600 text-white',
          'w-3.5 h-3.5 rounded-sm bg-rose-600 border-2 border-white shadow'
        );
        L.marker([landmark.lat, landmark.lng], {
          icon: L.divIcon({ html: destEl, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
          zIndexOffset: 360,
          title: landmark.name,
        }).addTo(markerLayer);
        bounds.extend([landmark.lat, landmark.lng]);
      }

      const explicitFitRoute = lastRecenterNonceRef.current !== recenterNonce;
      lastRecenterNonceRef.current = recenterNonce;
      if (bounds.isValid() && (!isWalkNavActive || explicitFitRoute)) {
        map.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
      }
      return;
    }

    // Idle mode
    L.polyline(
      purpleAll.map((s) => [s.lat, s.lng] as [number, number]),
      { color: '#7C3AED', opacity: 0.85, weight: 4.5 }
    ).addTo(trackLayer);
    L.polyline(
      aquaAll.map((s) => [s.lat, s.lng] as [number, number]),
      { color: '#06B6D4', opacity: 0.85, weight: 4.5 }
    ).addTo(trackLayer);

    PUNE_METRO_STATIONS.forEach((station) => {
      const isSelected = station.id === idleNearestStation.id;
      const el = isSelected
        ? makeCalloutElement(
            `${userCoords ? 'Nearest · ' : ''}${formatShortStationName(station.name)}`,
            'bg-slate-900 text-white',
            'w-3.5 h-3.5 rounded-full bg-slate-900 border-2 border-white shadow'
          )
        : makeStationDotElement(
            station.interchange
              ? 'bg-indigo-600'
              : station.line === 'PURPLE'
                ? 'bg-violet-600'
                : 'bg-cyan-600',
            station.interchange
          );

      const marker = L.marker([station.lat, station.lng], {
        icon: L.divIcon({ html: el, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
        zIndexOffset: isSelected ? 220 : station.interchange ? 150 : 50,
        title: `${station.name} Metro Station`,
      });
      marker.on('click', () => onSelectStation?.(station));
      marker.addTo(markerLayer);
    });

    if (userCoords) {
      const gpsEl = makeCalloutElement(
        'Your Location',
        'bg-emerald-700 text-white',
        'relative w-3.5 h-3.5 rounded-full bg-emerald-600 border-2 border-white shadow',
        true
      );
      L.marker([userCoords.lat, userCoords.lng], {
        icon: L.divIcon({ html: gpsEl, className: '', iconSize: [0, 0], iconAnchor: [0, 0] }),
        zIndexOffset: 300,
      }).addTo(markerLayer);

      bounds.extend([userCoords.lat, userCoords.lng]);
      bounds.extend([idleNearestStation.lat, idleNearestStation.lng]);
      const explicitFitRoute = lastRecenterNonceRef.current !== recenterNonce;
      lastRecenterNonceRef.current = recenterNonce;
      if (bounds.isValid() && (!isWalkNavActive || explicitFitRoute)) {
        map.fitBounds(bounds, { padding: [68, 68], maxZoom: 16 });
      }
    } else {
      lastRecenterNonceRef.current = recenterNonce;
    }
  }, [
    activeRoute,
    idleNearestStation,
    effectiveOriginStart,
    landmark,
    userCoords,
    disambiguationCandidates,
    highlightedCandidateId,
    onSelectCandidate,
    onSelectStation,
    recenterNonce,
    isWalkNavActive,
  ]);

  // Auto-zoom tightly to walking/access leg when Walk mode is active or focused
  useEffect(() => {
    const map = mapRef.current;
    if (!map || (!focusAccessNonce && !isWalkNavActive)) return;
    const targetStation = activeRoute ? activeRoute.origin : idleNearestStation;
    const startPt = activeRoute
      ? effectiveOriginStart
      : userCoords
        ? { name: 'Your Current Location', lat: userCoords.lat, lng: userCoords.lng }
        : null;
    if (!targetStation || !startPt) return;
    const walkBounds = L.latLngBounds([
      [startPt.lat, startPt.lng],
      [targetStation.lat, targetStation.lng],
    ]);
    if (walkBounds.isValid()) {
      map.fitBounds(walkBounds, { padding: [64, 64], maxZoom: 18, animate: true });
    }
  }, [focusAccessNonce, isWalkNavActive, activeRoute, effectiveOriginStart, userCoords, idleNearestStation]);

  // First-mile OSRM street/walk access route (Active or Idle w/ GPS)
  useEffect(() => {
    const accessLayer = accessLayerRef.current;
    if (!accessLayer) return;
    accessLayer.clearLayers();

    const targetStation = activeRoute ? activeRoute.origin : userCoords ? idleNearestStation : null;
    const startPt = activeRoute
      ? effectiveOriginStart
      : userCoords
        ? { name: 'Your Current Location', lat: userCoords.lat, lng: userCoords.lng }
        : null;

    if (!targetStation || !startPt) return;

    const straightKm = haversineKm(startPt.lat, startPt.lng, targetStation.lat, targetStation.lng);
    const preferredMode: 'WALKING' | 'DRIVING' =
      accessModeOverride ?? (straightKm > 1.2 ? 'DRIVING' : 'WALKING');
    let cancelled = false;

    const drawCased = (coords: [number, number][]) => {
      if (cancelled) return;
      accessLayer.clearLayers();
      L.polyline(coords, { color: '#FFFFFF', opacity: 0.95, weight: 9 }).addTo(accessLayer);
      L.polyline(coords, {
        color: '#059669',
        opacity: 0.96,
        weight: 5,
        dashArray: preferredMode === 'WALKING' ? '6 6' : undefined,
      }).addTo(accessLayer);
    };

    if (straightKm >= 0.02) {
      drawCased([
        [startPt.lat, startPt.lng],
        [targetStation.lat, targetStation.lng],
      ]);
    }

    fetchOsrmLeg(startPt, targetStation, preferredMode, `${targetStation.name} Metro`).then(
      (osrm) => {
        if (cancelled) return;
        if (!osrm) {
          if (onLegMetrics) {
            const fallbackKm = Number(straightKm.toFixed(2));
            onLegMetrics({
              access: {
                distanceKm: fallbackKm,
                minutes: Math.max(
                  1,
                  Math.round(
                    preferredMode === 'WALKING' ? fallbackKm * 12 : fallbackKm * 3 + 2
                  )
                ),
                mode: preferredMode,
                steps: [
                  {
                    instruction: `Head toward ${targetStation.name} Metro Station`,
                    distanceMeters: Math.round(fallbackKm * 1000),
                    durationMinutes: Math.max(1, Math.round(fallbackKm * 12)),
                    maneuverType: 'depart',
                  },
                ],
              },
            });
          }
          return;
        }

        if (straightKm >= 0.02) {
          drawCased(osrm.coords);
          const map = mapRef.current;
          if (map && isWalkNavActive && osrm.coords.length >= 2) {
            const pathBounds = L.latLngBounds(osrm.coords);
            if (pathBounds.isValid()) {
              map.fitBounds(pathBounds, { padding: [64, 64], maxZoom: 18, animate: true });
            }
          }
        }
        if (onLegMetrics) {
          onLegMetrics({
            access: {
              distanceKm: osrm.distanceKm,
              minutes: osrm.minutes,
              mode: preferredMode,
              viaRoad: osrm.viaRoad,
              steps: osrm.steps,
            },
          });
        }
      }
    );

    return () => {
      cancelled = true;
      accessLayer.clearLayers();
    };
  }, [
    activeRoute,
    effectiveOriginStart,
    userCoords,
    idleNearestStation,
    accessModeOverride,
    isWalkNavActive,
    onLegMetrics,
  ]);

  // Last-mile OSRM street/walk exit route
  useEffect(() => {
    const exitLayer = exitLayerRef.current;
    if (!exitLayer) return;
    exitLayer.clearLayers();

    if (!activeRoute || !landmark) return;
    const dest = activeRoute.destination;
    const straightKm = haversineKm(dest.lat, dest.lng, landmark.lat, landmark.lng);
    if (straightKm < 0.03) return;

    const preferredMode: 'WALKING' | 'DRIVING' = straightKm > 1.2 ? 'DRIVING' : 'WALKING';
    let cancelled = false;

    const drawCased = (coords: [number, number][]) => {
      if (cancelled) return;
      exitLayer.clearLayers();
      L.polyline(coords, { color: '#FFFFFF', opacity: 0.95, weight: 8.5 }).addTo(exitLayer);
      L.polyline(coords, {
        color: '#E11D48',
        opacity: 0.95,
        weight: 4.5,
        dashArray: preferredMode === 'WALKING' ? '6 6' : undefined,
      }).addTo(exitLayer);
    };

    drawCased([
      [dest.lat, dest.lng],
      [landmark.lat, landmark.lng],
    ]);

    fetchOsrmLeg(dest, landmark, preferredMode).then((osrm) => {
      if (cancelled || !osrm) return;
      drawCased(osrm.coords);
      if (onLegMetrics) {
        onLegMetrics({
          exit: {
            distanceKm: osrm.distanceKm,
            minutes: osrm.minutes,
            mode: preferredMode,
          },
        });
      }
    });

    return () => {
      cancelled = true;
      exitLayer.clearLayers();
    };
  }, [activeRoute, landmark, onLegMetrics]);

  return (
    <div className="relative z-0 isolate w-full h-full min-h-[340px] rounded-2xl overflow-hidden border border-slate-200 shadow-sm bg-slate-100">
      <div ref={containerRef} className="w-full h-full min-h-[340px]" />
    </div>
  );
}
