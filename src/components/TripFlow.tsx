import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  CornerUpRight,
  ExternalLink,
  Footprints,
  LocateFixed,
  Loader2,
  MapPin,
  MessageCircle,
  Navigation,
  Search,
  Smartphone,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import {
  PUNE_LANDMARKS,
  PUNE_METRO_STATIONS,
  computeMetroRoute,
  findNearestStation,
  haversineKm,
  type ComputedRoute,
  type MetroStation,
} from '../data/puneMetro';
import { safeFetchJson } from '../lib/http';
import {
  estimateCabOptions,
  haversineKmBetweenPoints,
  type CabCategoryKey,
  type CabPoint,
} from '../lib/cabs';
import { TRANSLATIONS, type AppLang, type TranslationBundle } from '../lib/i18n';
import type { PlaceCandidate, RouteEndpointPoint } from './CommandBar';
import PuneMetroMap, {
  type LegMetric,
  type RouteAccessStep,
  type RouteLegMetrics,
} from './PuneMetroMap';

export type TripFsmState = 'IDLE' | 'DISAMBIGUATE' | 'PREVIEW';

export type OriginPoint = RouteEndpointPoint;

export interface DisambiguationState {
  field: 'destination' | 'origin';
  query: string;
  prompt: string;
  candidates: PlaceCandidate[];
  webSources: Array<{ title: string; uri: string }>;
  passengerCount: number;
  resolvedOrigin?: {
    station: MetroStation;
    originLandmark: RouteEndpointPoint | null;
    usedDefaultFallback?: boolean;
  };
  pendingDestinationText?: string;
}

interface TripFlowProps {
  lang: AppLang;
  fsmState: TripFsmState;
  originStationId: string;
  userCoords: { lat: number; lng: number } | null;
  previewOriginLandmark: OriginPoint | null;
  previewRoute: ComputedRoute | null;
  previewLandmark: RouteEndpointPoint | null;
  usedDefaultFallback?: boolean;
  webSources?: Array<{ title: string; uri: string }>;
  disambiguation: DisambiguationState | null;
  passengerCount: number;
  quotaExceeded: boolean;
  onQuotaExceeded: () => void;
  onOriginChange: (stationId: string) => void;
  onUserCoordsDetected: (coords: { lat: number; lng: number }, nearestStationId: string) => void;
  onEnterPreview: (payload: {
    route: ComputedRoute;
    originLandmark?: OriginPoint | null;
    landmark: RouteEndpointPoint | null;
    passengerCount: number;
    usedDefaultFallback?: boolean;
    webSources?: Array<{ title: string; uri: string }>;
  }) => void;
  onEnterDisambiguate?: (state: DisambiguationState) => void;
  onPassengerCountChange: (count: number) => void;
  onResetToIdle: () => void;
}

const PUNE_METRO_WHATSAPP_URL = 'https://wa.me/919420101990?text=Hi';
const PUNE_METRO_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=org.mahametro.punemobileapp';
const PUNE_METRO_APPLE_APP_URL =
  'https://apps.apple.com/in/search?term=Pune%20Metro%20Official%20App';
const PUNE_METRO_WEB_URL = 'https://www.punemetrorail.org';

type CabLegKey = 'FIRST_MILE' | 'LAST_MILE' | 'DIRECT';

interface WalkToStationBoxProps {
  t: TranslationBundle['trip'];
  station: MetroStation;
  startCoord: { lat: number; lng: number } | null;
  startLabel: string;
  accessMetric?: LegMetric;
  accessModeOverride: 'WALKING' | 'DRIVING' | null;
  selectedCabCategory: CabCategoryKey;
  isLocating: boolean;
  isWalkNavActive: boolean;
  showSteps: boolean;
  onSelectCabCategory: (cat: CabCategoryKey) => void;
  onModeChange: (mode: 'WALKING' | 'DRIVING') => void;
  onStartWalk: () => void;
  onStopWalk: () => void;
  onToggleSteps: () => void;
}

function formatStepDistance(meters: number): string {
  if (meters <= 0) return '';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${meters} m`;
}

function WalkToStationBox({
  t,
  station,
  startCoord,
  startLabel,
  accessMetric,
  accessModeOverride,
  selectedCabCategory,
  isLocating,
  isWalkNavActive,
  showSteps,
  onSelectCabCategory,
  onModeChange,
  onStartWalk,
  onStopWalk,
  onToggleSteps,
}: WalkToStationBoxProps) {
  const wb = t.walkBox;
  const directKm = startCoord
    ? haversineKm(startCoord.lat, startCoord.lng, station.lat, station.lng)
    : null;
  const directMeters = directKm !== null ? Math.round(directKm * 1000) : null;
  const effectiveMode: 'WALKING' | 'DRIVING' =
    accessModeOverride ??
    accessMetric?.mode ??
    (directKm !== null && directKm > 1.2 ? 'DRIVING' : 'WALKING');

  const displayDistanceKm =
    accessMetric?.distanceKm ??
    (directKm !== null ? Number(directKm.toFixed(2)) : null);
  const displayMinutes =
    accessMetric?.minutes ??
    (displayDistanceKm !== null
      ? Math.max(
          1,
          Math.round(effectiveMode === 'WALKING' ? displayDistanceKm * 12 : displayDistanceKm * 3 + 2)
        )
      : null);

  const steps: RouteAccessStep[] =
    accessMetric?.steps && accessMetric.steps.length > 0
      ? accessMetric.steps
      : startCoord
        ? [
            {
              instruction: `Head toward ${station.name} Metro Station`,
              distanceMeters: directMeters ?? 0,
              durationMinutes: displayMinutes ?? 1,
              maneuverType: 'depart',
            },
            {
              instruction: `Arrive at ${station.name} Metro Station`,
              distanceMeters: 0,
              durationMinutes: 0,
              maneuverType: 'arrive',
            },
          ]
        : [];

  const arrived = Boolean(isWalkNavActive && directMeters !== null && directMeters <= 45);
  const primaryStepText =
    steps[0]?.instruction || `Head toward ${station.name} Metro Station`;

  const distanceText =
    displayDistanceKm !== null
      ? displayDistanceKm < 1
        ? `${Math.round(displayDistanceKm * 1000)} m`
        : `${displayDistanceKm.toFixed(2)} km`
      : '';

  const feederCabOptions = startCoord
    ? estimateCabOptions(
        {
          name: startLabel || 'Your Current Location',
          lat: startCoord.lat,
          lng: startCoord.lng,
        },
        {
          name: `${station.name} Metro`,
          lat: station.lat,
          lng: station.lng,
        },
        displayDistanceKm ?? 0.6
      )
    : [];

  const activeFeederCab =
    feederCabOptions.find((o) => o.category === selectedCabCategory) || feederCabOptions[1];

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white shadow-sm overflow-hidden">
      {isWalkNavActive && startCoord && (
        <div
          className={`px-4 py-2.5 flex items-center justify-between gap-3 text-white ${
            arrived ? 'bg-emerald-800' : 'bg-emerald-700'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {arrived ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-200" />
            ) : (
              <CornerUpRight className="w-4 h-4 shrink-0 text-emerald-100" />
            )}
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold truncate">
                {arrived ? wb.arrivedBanner : primaryStepText}
              </p>
              <p className="text-[11px] text-emerald-100 truncate tabular-nums">
                {wb.liveBanner}
                {displayMinutes !== null ? ` · ${displayMinutes} min` : ''}
                {distanceText ? ` (${distanceText})` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onStopWalk}
            className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-semibold shrink-0 transition-colors"
          >
            {wb.stopWalk}
          </button>
        </div>
      )}

      <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200/80 text-emerald-700 flex items-center justify-center shrink-0">
            {effectiveMode === 'DRIVING' ? (
              <Car className="w-5 h-5" />
            ) : (
              <Footprints className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="font-semibold text-emerald-700">
                {wb.badgeNearest}
              </span>
              {startCoord && accessMetric?.viaRoad && (
                <span className="text-slate-500 truncate">
                  · {wb.viaRoad} {accessMetric.viaRoad}
                </span>
              )}
            </div>

            <p className="text-sm font-bold text-slate-900 truncate mt-0.5">
              {!startCoord
                ? `${wb.needGpsTitle} · ${station.name}`
                : `${effectiveMode === 'DRIVING' ? wb.driveTo : wb.walkTo} ${station.name}`}
            </p>

            <p className="text-xs text-slate-600 truncate mt-0.5">
              {!startCoord ? (
                wb.needGpsSub
              ) : (
                <>
                  <span className="font-mono font-bold text-emerald-700">
                    {displayMinutes} min
                  </span>
                  {distanceText ? ` · ${distanceText}` : ''}
                  {startLabel ? ` · ${startLabel}` : ''}
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {startCoord ? (
            <>
              <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                <button
                  type="button"
                  onClick={() => onModeChange('WALKING')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors inline-flex items-center gap-1 ${
                    effectiveMode === 'WALKING'
                      ? 'bg-white text-emerald-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Footprints className="w-3 h-3" />
                  {wb.walkModeLabel}
                </button>
                <button
                  type="button"
                  onClick={() => onModeChange('DRIVING')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors inline-flex items-center gap-1 ${
                    effectiveMode === 'DRIVING'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Car className="w-3 h-3" />
                  {wb.driveModeLabel}
                </button>
              </div>

              {steps.length > 0 && (
                <button
                  type="button"
                  onClick={onToggleSteps}
                  className="min-h-[36px] px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 transition-colors"
                >
                  {showSteps ? wb.hideStepsBtn : wb.stepsBtn}
                  {showSteps ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                </button>
              )}

              {!isWalkNavActive ? (
                <button
                  type="button"
                  onClick={onStartWalk}
                  disabled={isLocating}
                  className="min-h-[36px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                >
                  {isLocating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Navigation className="w-3.5 h-3.5" />
                  )}
                  {wb.startWalk}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStopWalk}
                  className="min-h-[36px] px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors"
                >
                  {wb.stopWalk}
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={onStartWalk}
              disabled={isLocating}
              className="min-h-[38px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm transition-colors whitespace-nowrap"
            >
              {isLocating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Navigation className="w-3.5 h-3.5" />
              )}
              {wb.enableGpsWalk}
            </button>
          )}
        </div>
      </div>

      {startCoord && showSteps && steps.length > 0 && (
        <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-2.5 max-h-52 overflow-y-auto divide-y divide-slate-200/70">
          {steps.map((step, idx) => (
            <div key={`${idx}-${step.instruction}`} className="py-2 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <span className="text-slate-800 font-medium leading-snug">
                  {step.instruction}
                </span>
              </div>
              {step.distanceMeters > 0 && (
                <span className="font-mono text-[11px] font-semibold text-slate-500 shrink-0">
                  {formatStepDistance(step.distanceMeters)}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {startCoord && activeFeederCab && (
        <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-semibold text-slate-600 mr-1 inline-flex items-center gap-1">
              <Car className="w-3.5 h-3.5 text-cyan-700" />
              {wb.cabEstLabel}:
            </span>
            {feederCabOptions.slice(0, 4).map((opt) => {
              const selected = opt.category === activeFeederCab.category;
              return (
                <button
                  key={opt.category}
                  type="button"
                  onClick={() => onSelectCabCategory(opt.category)}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap ${
                    selected
                      ? 'bg-violet-600 text-white border-violet-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  {t.cabCategories[opt.category]}{' '}
                  <span className="font-mono">₹{opt.minFare}–₹{opt.maxFare}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={activeFeederCab.uberUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[32px] px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              {t.bookUber}
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={activeFeederCab.olaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[32px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              {t.bookOla}
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

export default function TripFlow({
  lang,
  fsmState,
  originStationId,
  userCoords,
  previewOriginLandmark,
  previewRoute,
  previewLandmark,
  usedDefaultFallback,
  webSources,
  disambiguation,
  passengerCount,
  quotaExceeded,
  onQuotaExceeded,
  onOriginChange,
  onUserCoordsDetected,
  onEnterPreview,
  onEnterDisambiguate,
  onPassengerCountChange,
  onResetToIdle,
}: TripFlowProps) {
  const t = TRANSLATIONS[lang].trip;

  const [destQueryInput, setDestQueryInput] = useState('');
  const [isLocating, setIsLocating] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [showBookingPopup, setShowBookingPopup] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [highlightedCandId, setHighlightedCandId] = useState<string | null>(null);
  const [legMetrics, setLegMetrics] = useState<RouteLegMetrics>({});
  const [selectedCabLeg, setSelectedCabLeg] = useState<CabLegKey>('DIRECT');
  const [selectedCabCategory, setSelectedCabCategory] = useState<CabCategoryKey>('auto');
  const [accessModeOverride, setAccessModeOverride] = useState<'WALKING' | 'DRIVING' | null>(null);
  const [focusAccessNonce, setFocusAccessNonce] = useState(0);
  const [isWalkNavActive, setIsWalkNavActive] = useState(false);
  const [showWalkSteps, setShowWalkSteps] = useState(false);
  const walkWatchIdRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (walkWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(walkWatchIdRef.current);
      }
    };
  }, []);

  const handleStopWalkNav = useCallback(() => {
    if (walkWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(walkWatchIdRef.current);
      walkWatchIdRef.current = null;
    }
    setIsWalkNavActive(false);
  }, []);

  const startLiveWatch = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    if (walkWatchIdRef.current !== null) {
      navigator.geolocation.clearWatch(walkWatchIdRef.current);
    }
    walkWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const nearest = findNearestStation(coords.lat, coords.lng);
        onUserCoordsDetected(coords, nearest.station.id);
      },
      () => {
        // Keep current route preview even if continuous GPS watch drops transiently
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
  }, [onUserCoordsDetected]);

  const handleStartWalkNav = useCallback(() => {
    setErrorMsg(null);
    if (!accessModeOverride) {
      setAccessModeOverride('WALKING');
    }
    setShowWalkSteps(true);

    if (userCoords) {
      setIsWalkNavActive(true);
      setFocusAccessNonce((n) => n + 1);
      startLiveWatch();
      return;
    }

    if (fsmState === 'PREVIEW' && previewOriginLandmark) {
      setIsWalkNavActive(true);
      setFocusAccessNonce((n) => n + 1);
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('Browser GPS unavailable; select your starting station.');
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const nearest = findNearestStation(coords.lat, coords.lng);
        onUserCoordsDetected(coords, nearest.station.id);
        setIsWalkNavActive(true);
        setFocusAccessNonce((n) => n + 1);
        setIsLocating(false);
        startLiveWatch();
      },
      () => {
        setErrorMsg('Location permission needed for live walking directions to the station.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  }, [accessModeOverride, fsmState, onUserCoordsDetected, previewOriginLandmark, startLiveWatch, userCoords]);

  const originStation = useMemo(
    () =>
      PUNE_METRO_STATIONS.find((s) => s.id === originStationId) ??
      PUNE_METRO_STATIONS.find((s) => s.id === 'vanaz')!,
    [originStationId]
  );

  const appStoreUrl = useMemo(() => {
    if (typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent)) {
      return PUNE_METRO_APPLE_APP_URL;
    }
    return PUNE_METRO_PLAY_STORE_URL;
  }, []);

  const handleLegMetrics = useCallback((partial: RouteLegMetrics) => {
    setLegMetrics((prev) => ({
      access: partial.access ?? prev.access,
      exit: partial.exit ?? prev.exit,
    }));
  }, []);

  const handleDetectGps = () => {
    setErrorMsg(null);
    if (!navigator.geolocation) {
      setErrorMsg('Browser GPS unavailable; using selected station.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        const nearest = findNearestStation(coords.lat, coords.lng);
        onUserCoordsDetected(coords, nearest.station.id);

        if (fsmState === 'PREVIEW' && previewRoute) {
          try {
            const { ok, data } = await safeFetchJson<any>('/api/route-preview', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                originStationId: nearest.station.id,
                destinationStationId: previewLandmark ? undefined : previewRoute.destination.id,
                destinationPlace: previewLandmark
                  ? {
                      name: previewLandmark.name,
                      formattedAddress: previewLandmark.formattedAddress,
                      lat: previewLandmark.lat,
                      lng: previewLandmark.lng,
                    }
                  : undefined,
                passengerCount,
                userLat: coords.lat,
                userLng: coords.lng,
              }),
            });
            if (ok && data?.action_type === 'TRIP_PLAN') {
              setLegMetrics({});
              onEnterPreview({
                route: data.route,
                originLandmark: data.originLandmark ?? null,
                landmark: data.landmark ?? null,
                passengerCount: data.passenger_count,
                usedDefaultFallback: false,
                webSources: data.webSources ?? webSources,
              });
            }
          } catch {
            // Keep existing preview if refresh fails
          }
        }
        setIsLocating(false);
      },
      () => {
        setErrorMsg('Location access skipped or blocked by browser permissions.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  const handleQuickLandmark = async (landmarkName: string) => {
    const clean = landmarkName.trim();
    if (!clean || isPreviewLoading) return;
    setIsPreviewLoading(true);
    setErrorMsg(null);
    setLegMetrics({});
    try {
      const { ok, data, error } = await safeFetchJson<any>('/api/route-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originStationId,
          destinationLandmark: clean,
          passengerCount,
          userLat: userCoords?.lat,
          userLng: userCoords?.lng,
        }),
      });
      if (!ok || !data) throw new Error(error || 'Could not preview route.');
      if (data.quotaExceeded) onQuotaExceeded();
      if (data.action_type === 'DISAMBIGUATE_PLACE' && onEnterDisambiguate) {
        onEnterDisambiguate({
          field: data.field,
          query: data.query,
          prompt: data.prompt,
          candidates: data.candidates,
          webSources: data.webSources ?? [],
          passengerCount: data.passenger_count ?? passengerCount,
          resolvedOrigin: data.resolvedOrigin,
        });
        return;
      }
      setSelectedCabLeg(data.landmark ? 'LAST_MILE' : data.originLandmark ? 'FIRST_MILE' : 'DIRECT');
      onEnterPreview({
        route: data.route,
        originLandmark: data.originLandmark ?? null,
        landmark: data.landmark ?? null,
        passengerCount: data.passenger_count,
        usedDefaultFallback: Boolean(data.usedDefaultFallback),
        webSources: data.webSources,
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to preview route.');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleSelectDisambiguatedCandidate = async (cand: PlaceCandidate) => {
    if (!disambiguation) return;
    setIsPreviewLoading(true);
    setErrorMsg(null);
    setLegMetrics({});

    try {
      const isOriginChoice = disambiguation.field === 'origin';
      const bodyPayload: Record<string, unknown> = {
        passengerCount: disambiguation.passengerCount,
        userLat: userCoords?.lat,
        userLng: userCoords?.lng,
      };

      if (isOriginChoice) {
        bodyPayload.originPlace = {
          placeId: cand.placeId,
          name: cand.name,
          formattedAddress: cand.formattedAddress,
          lat: cand.lat,
          lng: cand.lng,
        };
        bodyPayload.destinationLandmark = disambiguation.pendingDestinationText || 'Ramwadi';
      } else {
        bodyPayload.originStationId =
          disambiguation.resolvedOrigin?.station?.id || originStationId;
        if (
          disambiguation.resolvedOrigin?.originLandmark &&
          disambiguation.resolvedOrigin.originLandmark.name !== 'Your Current Location'
        ) {
          bodyPayload.originPlace = disambiguation.resolvedOrigin.originLandmark;
        }
        bodyPayload.destinationPlace = {
          placeId: cand.placeId,
          name: cand.name,
          formattedAddress: cand.formattedAddress,
          lat: cand.lat,
          lng: cand.lng,
        };
      }

      const { ok, data, error } = await safeFetchJson<any>('/api/route-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      if (!ok || !data) throw new Error(error || 'Could not compute route.');
      if (data.quotaExceeded) onQuotaExceeded();

      if (data.action_type === 'DISAMBIGUATE_PLACE' && onEnterDisambiguate) {
        onEnterDisambiguate({
          field: data.field,
          query: data.query,
          prompt: data.prompt,
          candidates: data.candidates,
          webSources: data.webSources ?? [],
          passengerCount: data.passenger_count ?? disambiguation.passengerCount,
          resolvedOrigin: data.resolvedOrigin,
        });
        return;
      }

      onOriginChange(data.route.origin.id);
      setSelectedCabLeg(data.landmark ? 'LAST_MILE' : data.originLandmark ? 'FIRST_MILE' : 'DIRECT');
      onEnterPreview({
        route: data.route,
        originLandmark: data.originLandmark ?? disambiguation.resolvedOrigin?.originLandmark ?? null,
        landmark: data.landmark ?? null,
        passengerCount: data.passenger_count,
        usedDefaultFallback: Boolean(data.usedDefaultFallback),
        webSources:
          data.webSources ?? (disambiguation.webSources.length > 0 ? disambiguation.webSources : undefined),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to compute route for selected place.');
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleStationClickOnMap = (station: MetroStation) => {
    if (fsmState === 'IDLE') {
      setLegMetrics({});
      const route = computeMetroRoute(originStationId, station.id, {
        lat: station.lat,
        lng: station.lng,
      });
      setSelectedCabLeg(userCoords ? 'FIRST_MILE' : 'DIRECT');
      onEnterPreview({
        route,
        originLandmark: userCoords
          ? {
              name: 'Your Current Location',
              formattedAddress: 'Live GPS Location',
              lat: userCoords.lat,
              lng: userCoords.lng,
            }
          : null,
        landmark: null,
        passengerCount,
        usedDefaultFallback: !userCoords,
      });
    }
  };

  const handleManualOriginChange = (newOriginId: string) => {
    onOriginChange(newOriginId);
    setLegMetrics({});
    if (previewRoute) {
      const updated = computeMetroRoute(
        newOriginId,
        previewRoute.destination.id,
        previewLandmark
          ? { lat: previewLandmark.lat, lng: previewLandmark.lng }
          : undefined
      );
      onEnterPreview({
        route: updated,
        originLandmark: null,
        landmark: previewLandmark,
        passengerCount,
        usedDefaultFallback: false,
        webSources,
      });
    }
  };

  const handleManualDestChange = (newDestId: string) => {
    if (!previewRoute) return;
    setLegMetrics({});
    const destStation = PUNE_METRO_STATIONS.find((s) => s.id === newDestId);
    if (!destStation) return;
    const updated = computeMetroRoute(previewRoute.origin.id, destStation.id, undefined);
    onEnterPreview({
      route: updated,
      originLandmark: previewOriginLandmark,
      landmark: null,
      passengerCount,
      usedDefaultFallback,
    });
  };

  // Compute Cab Legs for Preview View (must run unconditionally or cleanly memoized outside early returns? Better: compute cleanly before/inside PREVIEW)
  // STATE D — DETERMINISTIC PLACE DISAMBIGUATION
  if (fsmState === 'DISAMBIGUATE' && disambiguation) {
    return (
      <section className="space-y-4">
        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-2.5 rounded-xl text-xs">
            {errorMsg}
          </div>
        )}

        <div className="h-[340px] sm:h-[380px] w-full">
          <PuneMetroMap
            selectedOriginId={disambiguation.resolvedOrigin?.station?.id || originStationId}
            activeRoute={null}
            userCoords={userCoords}
            disambiguationCandidates={disambiguation.candidates}
            highlightedCandidateId={highlightedCandId}
            onSelectCandidate={(id) => {
              const found = disambiguation.candidates.find((c) => c.id === id);
              if (found) handleSelectDisambiguatedCandidate(found);
            }}
            onLocateMe={handleDetectGps}
            isLocating={isLocating}
            quotaExceeded={quotaExceeded}
            onQuotaExceeded={onQuotaExceeded}
          />
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <p className="text-xs font-medium text-violet-700">
                Confirm Exact Pune Location · {disambiguation.candidates.length} Matches Found
              </p>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-1">
                {disambiguation.prompt}
              </h2>
            </div>
            <button
              type="button"
              onClick={onResetToIdle}
              className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              {t.bookingModal.cancel}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-4">
            {disambiguation.candidates.map((cand, idx) => (
              <button
                key={cand.id}
                type="button"
                disabled={isPreviewLoading}
                onMouseEnter={() => setHighlightedCandId(cand.id)}
                onMouseLeave={() => setHighlightedCandId(null)}
                onClick={() => handleSelectDisambiguatedCandidate(cand)}
                className="text-left p-4 rounded-xl border border-slate-200 hover:border-violet-500 hover:bg-violet-50/50 transition-all flex items-start gap-3 group disabled:opacity-60"
              >
                <span className="w-7 h-7 rounded-full bg-slate-900 group-hover:bg-violet-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5 transition-colors">
                  {idx + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 truncate">{cand.name}</h3>
                    <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-violet-600 shrink-0" />
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">
                    {cand.formattedAddress}
                  </p>
                  <p className="text-xs font-medium text-emerald-700 mt-2 flex items-center gap-1.5">
                    {cand.accessMode === 'DRIVING' ? (
                      <Car className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Footprints className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      Nearest Metro: {cand.nearestStation.name} · {cand.distanceToStationKm} km (
                      ~{cand.minutesToStation} min{' '}
                      {cand.accessMode === 'DRIVING' ? 'auto/cab' : 'walk'})
                    </span>
                  </p>
                </div>
              </button>
            ))}
          </div>

          {disambiguation.webSources.length > 0 && (
            <div className="pt-4 mt-4 border-t border-slate-100 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span>Verified via Web Search:</span>
              {disambiguation.webSources.map((src) => (
                <a
                  key={src.uri}
                  href={src.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-violet-700 hover:underline"
                >
                  {src.title}
                  <ExternalLink className="w-3 h-3" />
                </a>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  // STATE B — ROUTE & FARE PREVIEW (Map + Structured Transit Card + Uber & Ola Cab Estimates + Booking Modal)
  if (fsmState === 'PREVIEW' && previewRoute) {
    const totalFare = previewRoute.farePerPassenger * passengerCount;
    const accessDistance = legMetrics.access?.distanceKm ?? previewOriginLandmark?.distanceKm;
    const accessMinutes = legMetrics.access?.minutes ?? previewOriginLandmark?.walkMinutes;
    const accessMode = legMetrics.access?.mode ?? previewOriginLandmark?.accessMode ?? 'WALKING';

    const exitDistance = legMetrics.exit?.distanceKm ?? previewLandmark?.distanceKm;
    const exitMinutes = legMetrics.exit?.minutes ?? previewRoute.walkingMinutesToLandmark;
    const exitMode = legMetrics.exit?.mode ?? previewLandmark?.accessMode ?? 'WALKING';

    // Build dynamic Uber / Ola cab leg options
    const startPoint: CabPoint = previewOriginLandmark
      ? {
          name: previewOriginLandmark.name,
          lat: previewOriginLandmark.lat,
          lng: previewOriginLandmark.lng,
        }
      : userCoords
        ? {
            name: 'Your Current Location',
            lat: userCoords.lat,
            lng: userCoords.lng,
          }
        : {
            name: `${previewRoute.origin.name} Metro Station`,
            lat: previewRoute.origin.lat,
            lng: previewRoute.origin.lng,
          };

    const boardPoint: CabPoint = {
      name: `${previewRoute.origin.name} Metro`,
      lat: previewRoute.origin.lat,
      lng: previewRoute.origin.lng,
    };
    const exitPoint: CabPoint = {
      name: `${previewRoute.destination.name} Metro`,
      lat: previewRoute.destination.lat,
      lng: previewRoute.destination.lng,
    };
    const finalDestPoint: CabPoint = previewLandmark
      ? {
          name: previewLandmark.name,
          lat: previewLandmark.lat,
          lng: previewLandmark.lng,
        }
      : exitPoint;

    const hasFirstMile = Boolean(previewOriginLandmark || userCoords);
    const hasLastMile = Boolean(previewLandmark);

    const availableCabLegs: {
      key: CabLegKey;
      label: string;
      pickup: CabPoint;
      dropoff: CabPoint;
      km: number;
    }[] = [];

    if (hasLastMile) {
      availableCabLegs.push({
        key: 'LAST_MILE',
        label: t.lastMile,
        pickup: exitPoint,
        dropoff: finalDestPoint,
        km: exitDistance ?? haversineKmBetweenPoints(exitPoint, finalDestPoint),
      });
    }
    if (hasFirstMile) {
      availableCabLegs.push({
        key: 'FIRST_MILE',
        label: t.firstMile,
        pickup: startPoint,
        dropoff: boardPoint,
        km: accessDistance ?? haversineKmBetweenPoints(startPoint, boardPoint),
      });
    }
    availableCabLegs.push({
      key: 'DIRECT',
      label: t.directCab,
      pickup: startPoint,
      dropoff: finalDestPoint,
      km: Math.max(0.8, Number((haversineKmBetweenPoints(startPoint, finalDestPoint) * 1.22).toFixed(2))),
    });

    const activeCabLeg =
      availableCabLegs.find((l) => l.key === selectedCabLeg) || availableCabLegs[0];
    const cabOptions = estimateCabOptions(
      activeCabLeg.pickup,
      activeCabLeg.dropoff,
      activeCabLeg.km
    );
    const selectedCabOption =
      cabOptions.find((o) => o.category === selectedCabCategory) || cabOptions[1];

    return (
      <section className="space-y-4">
        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-2.5 rounded-xl text-xs">
            {errorMsg}
          </div>
        )}

        {/* Top Interactive Map */}
        <div className="h-[340px] sm:h-[390px] w-full">
          <PuneMetroMap
            selectedOriginId={previewRoute.origin.id}
            activeRoute={previewRoute}
            originLandmark={previewOriginLandmark}
            landmark={previewLandmark}
            userCoords={userCoords}
            onLocateMe={handleDetectGps}
            isLocating={isLocating}
            onLegMetrics={handleLegMetrics}
            quotaExceeded={quotaExceeded}
            onQuotaExceeded={onQuotaExceeded}
            accessModeOverride={accessModeOverride}
            focusAccessNonce={focusAccessNonce}
            isWalkNavActive={isWalkNavActive}
          />
        </div>

        {/* Google Maps-style Rectangular Walk / Access Box directly below Map */}
        <WalkToStationBox
          t={t}
          station={previewRoute.origin}
          startCoord={
            previewOriginLandmark
              ? { lat: previewOriginLandmark.lat, lng: previewOriginLandmark.lng }
              : userCoords
          }
          startLabel={
            previewOriginLandmark
              ? previewOriginLandmark.name
              : userCoords
                ? 'Your GPS Location'
                : ''
          }
          accessMetric={legMetrics.access}
          accessModeOverride={accessModeOverride}
          selectedCabCategory={selectedCabCategory}
          isLocating={isLocating}
          isWalkNavActive={isWalkNavActive}
          showSteps={showWalkSteps}
          onSelectCabCategory={setSelectedCabCategory}
          onModeChange={(mode) => {
            setAccessModeOverride(mode);
            if (mode === 'WALKING') {
              setIsWalkNavActive(true);
            } else {
              handleStopWalkNav();
            }
            setFocusAccessNonce((n) => n + 1);
          }}
          onStartWalk={handleStartWalkNav}
          onStopWalk={handleStopWalkNav}
          onToggleSteps={() => setShowWalkSteps((v) => !v)}
        />

        {/* Bottom Structured Trip Preview Card */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-sm">
          {usedDefaultFallback && !userCoords && !previewOriginLandmark && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>{t.gpsMissingBanner}</span>
              <button
                type="button"
                onClick={handleDetectGps}
                disabled={isLocating}
                className="min-h-[32px] px-3 rounded-lg bg-amber-900 hover:bg-amber-950 text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {isLocating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
                {t.useMyGps}
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-slate-500 tabular-nums">
                {t.doorToDoor} · {previewRoute.stopCount} {t.stops} · ~
                {previewRoute.estimatedMinutes} {t.minMetro}
              </p>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-1 flex flex-wrap items-center gap-2 tracking-tight">
                <span>{previewRoute.origin.name}</span>
                <ArrowRight className="w-4 h-4 text-slate-400" />
                {previewRoute.interchange && (
                  <>
                    <span className="text-indigo-700">{previewRoute.interchange.name}</span>
                    <ArrowRight className="w-4 h-4 text-slate-400" />
                  </>
                )}
                <span className="text-violet-700">{previewRoute.destination.name}</span>
              </h2>

              {/* Leg-by-leg Journey Summary */}
              {(previewOriginLandmark || userCoords || previewLandmark) && (
                <div className="mt-2.5 flex flex-col gap-1.5 text-xs">
                  {(previewOriginLandmark || userCoords) && (
                    <div className="inline-flex items-center gap-2 text-emerald-800 font-medium tabular-nums">
                      {accessMode === 'DRIVING' ? (
                        <Car className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <LocateFixed className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                      )}
                      <span>
                        {previewOriginLandmark
                          ? `${previewOriginLandmark.name} → ${previewRoute.origin.name}`
                          : `Current Location → ${previewRoute.origin.name}`}
                        {accessDistance || accessMinutes
                          ? ` (${accessDistance ? `${accessDistance} km · ` : ''}${accessMinutes ? `${accessMinutes} min ${accessMode === 'DRIVING' ? 'auto/cab' : 'walk'}` : ''})`
                          : ''}
                      </span>
                    </div>
                  )}

                  {previewLandmark && (
                    <div className="inline-flex items-center gap-2 text-rose-800 font-medium tabular-nums">
                      {exitMode === 'DRIVING' ? (
                        <Car className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                      ) : (
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                      )}
                      <span>
                        {previewRoute.destination.name} → {previewLandmark.name}
                        {exitDistance || exitMinutes
                          ? ` (${exitDistance ? `${exitDistance} km · ` : ''}${exitMinutes} min ${exitMode === 'DRIVING' ? 'auto/cab' : 'walk'})`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {webSources && webSources.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                  <span>Location source:</span>
                  {webSources.map((src) => (
                    <a
                      key={src.uri}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-violet-700 hover:underline"
                    >
                      {src.title}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setShowBookingPopup(false);
                onResetToIdle();
              }}
              className="min-h-[40px] px-3.5 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-xl whitespace-nowrap shrink-0 transition-colors"
            >
              {t.changeRoute}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4">
            <label className="block">
              <span className="text-xs font-semibold text-slate-600">{t.boardStation}</span>
              <select
                value={previewRoute.origin.id}
                onChange={(e) => handleManualOriginChange(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-600 transition-colors"
              >
                {PUNE_METRO_STATIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.line === 'INTERCHANGE' ? 'Interchange' : s.line})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600">{t.exitStation}</span>
              <select
                value={previewRoute.destination.id}
                onChange={(e) => handleManualDestChange(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-600 transition-colors"
              >
                {PUNE_METRO_STATIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.line === 'INTERCHANGE' ? 'Interchange' : s.line})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                {t.passengers}
              </span>
              <select
                value={passengerCount}
                onChange={(e) => onPassengerCountChange(Number(e.target.value))}
                className="mt-1.5 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white text-sm font-medium text-slate-900 font-mono tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-600 transition-colors"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? t.passengerSingular : t.passengerPlural}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-50/90 -mx-5 sm:-mx-6 -mb-5 sm:-mb-6 px-5 sm:px-6 py-4 mt-2 border-t border-slate-200/80 rounded-b-2xl">
            <div>
              <span className="text-xs font-medium text-slate-500 block tabular-nums">
                {t.estMetroFare} · ₹{previewRoute.farePerPassenger} × {passengerCount}
              </span>
              <span className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                ₹{totalFare}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowBookingPopup(true)}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-colors shadow-sm"
            >
              <Ticket className="w-4 h-4" />
              {t.bookMetroTicket}
            </button>
          </div>
        </div>

        {/* Dynamic Auto & Cab Fare Options + Exact Uber & Ola Deep Links */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Car className="w-4 h-4 text-cyan-700" />
                {t.cabTitle}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">{t.cabSubtitle}</p>
            </div>

            {/* Leg Selector */}
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
              {availableCabLegs.map((leg) => (
                <button
                  key={leg.key}
                  type="button"
                  onClick={() => setSelectedCabLeg(leg.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    activeCabLeg.key === leg.key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {leg.label}
                </button>
              ))}
            </div>
          </div>

          <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <span>
              <strong className="text-slate-900">{activeCabLeg.pickup.name}</strong> →{' '}
              <strong className="text-slate-900">{activeCabLeg.dropoff.name}</strong>
            </span>
            <span className="font-mono font-semibold text-slate-800">
              ~{activeCabLeg.km} km
            </span>
          </div>

          {/* Vehicle Categories */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {cabOptions.map((opt) => {
              const active = opt.category === selectedCabOption.category;
              return (
                <button
                  key={opt.category}
                  type="button"
                  onClick={() => setSelectedCabCategory(opt.category)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    active
                      ? 'border-violet-600 bg-violet-50/70 ring-2 ring-violet-600/20'
                      : 'border-slate-200 hover:border-slate-300 bg-white'
                  }`}
                >
                  <span className="block text-xs font-bold text-slate-900">
                    {t.cabCategories[opt.category]}
                  </span>
                  <span className="block text-sm font-mono font-bold text-violet-700 mt-1 tabular-nums">
                    ₹{opt.minFare}–₹{opt.maxFare}
                  </span>
                  <span className="block text-[11px] text-slate-500 mt-0.5">
                    ~{opt.etaMinutes} min pickup
                  </span>
                </button>
              );
            })}
          </div>

          {/* Exact Uber Universal Link & Ola Redirect Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <a
              href={selectedCabOption.uberUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-between gap-3 transition-colors"
            >
              <span>
                {t.bookUber} · {t.cabCategories[selectedCabOption.category]}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                ₹{selectedCabOption.minFare}–₹{selectedCabOption.maxFare}
                <ExternalLink className="w-3.5 h-3.5" />
              </span>
            </a>

            <a
              href={selectedCabOption.olaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[46px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-between gap-3 transition-colors"
            >
              <span>
                {t.bookOla} · {t.cabCategories[selectedCabOption.category]}
              </span>
              <span className="inline-flex items-center gap-1.5 text-xs text-emerald-100">
                ₹{selectedCabOption.minFare}–₹{selectedCabOption.maxFare}
                <ExternalLink className="w-3.5 h-3.5" />
              </span>
            </a>
          </div>
        </div>

        {/* Starting & Ending Station Popup + Official WhatsApp / Pune Metro App Redirect */}
        {showBookingPopup && (
          <div className="fixed inset-0 z-[100] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-2xl space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-violet-700">{t.bookingModal.badge}</p>
                  <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                    {t.bookingModal.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowBookingPopup(false)}
                  aria-label="Close booking dialog"
                  className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Starting & Ending Station Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 block">
                      {t.bookingModal.startStation}
                    </span>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">
                      {previewRoute.origin.name}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] font-medium uppercase tracking-wide text-slate-500 block">
                      {t.bookingModal.endStation}
                    </span>
                    <p className="text-sm font-bold text-violet-700 mt-0.5">
                      {previewRoute.destination.name}
                    </p>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    {passengerCount}{' '}
                    {passengerCount === 1 ? t.passengerSingular : t.passengerPlural}
                    {previewRoute.interchange
                      ? ` · ${t.bookingModal.changeAt} ${previewRoute.interchange.name}`
                      : ` · ${t.bookingModal.directLine}`}
                  </span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {t.bookingModal.fare} ₹{totalFare}
                  </span>
                </div>
              </div>

              {/* Official Redirect Buttons */}
              <div className="space-y-2.5">
                <p className="text-xs font-medium text-slate-600">
                  {t.bookingModal.chooseChannel}
                </p>

                <a
                  href={PUNE_METRO_WHATSAPP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowBookingPopup(false)}
                  className="w-full min-h-[52px] px-4 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-between gap-3 transition-colors shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <MessageCircle className="w-5 h-5 shrink-0" />
                    <div className="min-w-0 text-left">
                      <span className="block text-sm font-semibold">
                        {t.bookingModal.whatsappTitle}
                      </span>
                      <span className="block text-[11px] text-emerald-100 truncate">
                        {t.bookingModal.whatsappSub}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 shrink-0" />
                </a>

                <a
                  href={appStoreUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setShowBookingPopup(false)}
                  className="w-full min-h-[52px] px-4 py-3 rounded-xl bg-violet-600 hover:bg-violet-700 text-white flex items-center justify-between gap-3 transition-colors shadow-sm"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Smartphone className="w-5 h-5 shrink-0" />
                    <div className="min-w-0 text-left">
                      <span className="block text-sm font-semibold">
                        {t.bookingModal.appTitle}
                      </span>
                      <span className="block text-[11px] text-violet-100 truncate">
                        {t.bookingModal.appSub}
                      </span>
                    </div>
                  </div>
                  <ExternalLink className="w-4 h-4 shrink-0" />
                </a>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <a
                  href={PUNE_METRO_WEB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 hover:underline"
                >
                  punemetrorail.org
                  <ExternalLink className="w-3 h-3" />
                </a>
                <button
                  type="button"
                  onClick={() => setShowBookingPopup(false)}
                  className="font-semibold text-slate-700 hover:text-slate-900"
                >
                  {t.bookingModal.cancel}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    );
  }

  // STATE A — SELF-EXPLANATORY TRIP PLANNER + INTERACTIVE MAP
  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-3">
        <div className="h-[340px] sm:h-[420px] w-full">
          <PuneMetroMap
            selectedOriginId={originStationId}
            activeRoute={null}
            userCoords={userCoords}
            onSelectStation={handleStationClickOnMap}
            onLocateMe={handleDetectGps}
            isLocating={isLocating}
            onLegMetrics={handleLegMetrics}
            quotaExceeded={quotaExceeded}
            onQuotaExceeded={onQuotaExceeded}
            accessModeOverride={accessModeOverride}
            focusAccessNonce={focusAccessNonce}
            isWalkNavActive={isWalkNavActive}
          />
        </div>

        {/* Google Maps-style Rectangular Walk to Nearest Station Box directly below Map */}
        <WalkToStationBox
          t={t}
          station={originStation}
          startCoord={userCoords}
          startLabel={userCoords ? 'Your GPS Location' : ''}
          accessMetric={legMetrics.access}
          accessModeOverride={accessModeOverride}
          selectedCabCategory={selectedCabCategory}
          isLocating={isLocating}
          isWalkNavActive={isWalkNavActive}
          showSteps={showWalkSteps}
          onSelectCabCategory={setSelectedCabCategory}
          onModeChange={(mode) => {
            setAccessModeOverride(mode);
            if (mode === 'WALKING') {
              setIsWalkNavActive(true);
            } else {
              handleStopWalkNav();
            }
            setFocusAccessNonce((n) => n + 1);
          }}
          onStartWalk={handleStartWalkNav}
          onStopWalk={handleStopWalkNav}
          onToggleSteps={() => setShowWalkSteps((v) => !v)}
        />
      </div>

      <div className="lg:col-span-5 xl:col-span-4 flex flex-col justify-between bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-6 shadow-sm">
        <div className="space-y-4">
          <div>
            <p className="text-xs font-semibold text-violet-700">{t.subtitle}</p>
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 mt-1">
              {t.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">{t.helperText}</p>
          </div>

          {/* Step 1: Starting Point */}
          <div className="pt-4 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                {userCoords ? t.gpsActive : t.step1Origin}
              </span>
              <button
                type="button"
                onClick={handleDetectGps}
                disabled={isLocating}
                className="text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 px-2.5 py-1 rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                {isLocating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
                {userCoords ? t.refreshGps : t.detectGps}
              </button>
            </div>
            <select
              value={originStation.id}
              onChange={(e) => onOriginChange(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-white text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-600 transition-colors"
            >
              {PUNE_METRO_STATIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          {/* Step 2: Explicit Destination Search */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleQuickLandmark(destQueryInput);
            }}
            className="pt-4 border-t border-slate-100 space-y-2"
          >
            <label className="block text-xs font-semibold text-slate-700">
              {t.step2Dest}
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={destQueryInput}
                  onChange={(e) => setDestQueryInput(e.target.value)}
                  placeholder={t.destPlaceholder}
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-600 transition-colors"
                />
              </div>
              <button
                type="submit"
                disabled={isPreviewLoading || !destQueryInput.trim()}
                className="min-h-[44px] px-4 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors shadow-sm"
              >
                {isPreviewLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t.findRouteBtn}
              </button>
            </div>
          </form>

          {/* Quick Landmarks */}
          <div className="pt-4 border-t border-slate-100">
            <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5 mb-2.5">
              <Compass className="w-3.5 h-3.5 text-violet-600" />
              {t.quickLandmarks}
            </span>
            <div className="grid grid-cols-2 gap-2">
              {PUNE_LANDMARKS.slice(0, 4).map((lm) => (
                <button
                  key={lm.id}
                  type="button"
                  disabled={isPreviewLoading}
                  onClick={() => handleQuickLandmark(lm.name)}
                  className="min-h-[48px] px-3 py-2 text-left rounded-xl border border-slate-200/90 bg-slate-50/50 hover:border-violet-300 hover:bg-violet-50/70 transition-all group"
                >
                  <span className="block text-sm font-semibold text-slate-900 group-hover:text-violet-900 truncate">
                    {lm.name}
                  </span>
                  <span className="block text-[11px] text-slate-500 truncate">{lm.areaLabel}</span>
                </button>
              ))}
            </div>
          </div>

          {errorMsg && <p className="text-xs text-amber-800 bg-amber-50 p-2.5 rounded-lg">{errorMsg}</p>}
        </div>
      </div>
    </section>
  );
}
