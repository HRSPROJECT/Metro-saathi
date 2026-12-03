import React, { useCallback, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRight,
  Car,
  CheckCircle2,
  Compass,
  ExternalLink,
  Footprints,
  LocateFixed,
  Loader2,
  MapPin,
  RotateCcw,
  Ticket,
  Users,
} from 'lucide-react';
import {
  PUNE_LANDMARKS,
  PUNE_METRO_STATIONS,
  computeMetroRoute,
  findNearestStation,
  type ComputedRoute,
  type MetroStation,
} from '../data/puneMetro';
import type { TicketRecord } from '../lib/supabase';
import type { PlaceCandidate, RouteEndpointPoint } from './CommandBar';
import PuneMetroMap, { type RouteLegMetrics } from './PuneMetroMap';

export type TripFsmState = 'IDLE' | 'DISAMBIGUATE' | 'PREVIEW' | 'ACTIVE_TICKET';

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
  activeTicket: TicketRecord | null;
  recentTickets: TicketRecord[];
  userId: string;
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
  onTicketIssued: (ticket: TicketRecord) => void;
  onResetToIdle: () => void;
}

export default function TripFlow({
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
  activeTicket,
  recentTickets,
  userId,
  quotaExceeded,
  onQuotaExceeded,
  onOriginChange,
  onUserCoordsDetected,
  onEnterPreview,
  onEnterDisambiguate,
  onPassengerCountChange,
  onTicketIssued,
  onResetToIdle,
}: TripFlowProps) {
  const [isLocating, setIsLocating] = useState(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isIssuingTicket, setIsIssuingTicket] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [highlightedCandId, setHighlightedCandId] = useState<string | null>(null);
  const [legMetrics, setLegMetrics] = useState<RouteLegMetrics>({});

  const originStation = useMemo(
    () =>
      PUNE_METRO_STATIONS.find((s) => s.id === originStationId) ??
      PUNE_METRO_STATIONS.find((s) => s.id === 'vanaz')!,
    [originStationId]
  );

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

        // If currently previewing a route, immediately re-route from GPS -> Nearest Station -> Destination
        if (fsmState === 'PREVIEW' && previewRoute) {
          try {
            const res = await fetch('/api/route-preview', {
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
            const data = await res.json();
            if (res.ok && data.action_type === 'TRIP_PLAN') {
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
    setIsPreviewLoading(true);
    setErrorMsg(null);
    setLegMetrics({});
    try {
      const res = await fetch('/api/route-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originStationId,
          destinationLandmark: landmarkName,
          passengerCount,
          userLat: userCoords?.lat,
          userLng: userCoords?.lng,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not preview route.');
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

      const res = await fetch('/api/route-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not compute route.');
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

  const handleConfirmTicket = async () => {
    if (!previewRoute || isIssuingTicket) return;
    setIsIssuingTicket(true);
    setErrorMsg(null);
    const totalFare = previewRoute.farePerPassenger * passengerCount;
    try {
      const res = await fetch('/api/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: userId,
          source_station: previewRoute.origin.name,
          destination_station: previewRoute.destination.name,
          destination_landmark: previewLandmark?.name || null,
          interchange_station: previewRoute.interchange?.name || null,
          passenger_count: passengerCount,
          total_fare: totalFare,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to generate ticket.');
      onTicketIssued(data.ticket);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not generate QR ticket.');
    } finally {
      setIsIssuingTicket(false);
    }
  };

  // STATE C — ACTIVE TICKET SCREEN (TERMINAL STATE)
  if (fsmState === 'ACTIVE_TICKET' && activeTicket) {
    return (
      <section className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Active Metro QR Pass
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
              {activeTicket.source_station} to {activeTicket.destination_station}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {activeTicket.passenger_count} Passenger{activeTicket.passenger_count > 1 ? 's' : ''} ·{' '}
              <span className="font-mono tabular-nums">₹{activeTicket.total_fare}</span> · Token{' '}
              <span className="font-mono tabular-nums">{activeTicket.qr_token}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onResetToIdle}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Done / New Trip
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pt-6 items-center">
          <div className="md:col-span-5 flex flex-col items-center justify-center p-6 bg-slate-50 rounded-xl border border-slate-200">
            <div className="bg-white p-4 rounded-xl border border-slate-200">
              <QRCodeSVG
                value={JSON.stringify({
                  token: activeTicket.qr_token,
                  from: activeTicket.source_station,
                  to: activeTicket.destination_station,
                  pax: activeTicket.passenger_count,
                })}
                size={180}
                level="M"
              />
            </div>
            <p className="font-mono text-xs font-semibold text-slate-700 mt-3 tabular-nums">
              {activeTicket.qr_token}
            </p>
          </div>

          <div className="md:col-span-7 space-y-4">
            <div className="pb-4 border-b border-slate-100">
              <h3 className="text-sm font-semibold text-slate-900">Gate & Boarding Instructions</h3>
              <ol className="mt-3 space-y-2.5 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-violet-700 mt-0.5 tabular-nums">
                    01.
                  </span>
                  <span>
                    Scan this QR code at the AFC Entry Gate at{' '}
                    <strong className="font-semibold text-slate-900">
                      {activeTicket.source_station}
                    </strong>
                    .
                  </span>
                </li>
                {activeTicket.interchange_station && (
                  <li className="flex items-start gap-2.5">
                    <span className="font-mono text-xs font-semibold text-cyan-700 mt-0.5 tabular-nums">
                      02.
                    </span>
                    <span>
                      Transfer lines inside concourse at{' '}
                      <strong className="font-semibold text-slate-900">
                        {activeTicket.interchange_station} Interchange
                      </strong>{' '}
                      (no exit scan needed).
                    </span>
                  </li>
                )}
                <li className="flex items-start gap-2.5">
                  <span className="font-mono text-xs font-semibold text-violet-700 mt-0.5 tabular-nums">
                    {activeTicket.interchange_station ? '03.' : '02.'}
                  </span>
                  <span>
                    Exit at{' '}
                    <strong className="font-semibold text-slate-900">
                      {activeTicket.destination_station}
                    </strong>
                    {activeTicket.destination_landmark
                      ? ` towards ${activeTicket.destination_landmark}.`
                      : '.'}
                  </span>
                </li>
              </ol>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 text-sm">
              <div>
                <span className="text-xs text-slate-500 block">Total Fare Paid</span>
                <span className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  ₹{activeTicket.total_fare}
                </span>
              </div>
              <button
                type="button"
                onClick={onResetToIdle}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold whitespace-nowrap transition-colors"
              >
                Done / New Trip
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // STATE D — DETERMINISTIC PLACE DISAMBIGUATION (NO CHATBOTS)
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
              Cancel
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

  // STATE B — ROUTE & FARE PREVIEW (Top 55% Map + Bottom 45% Confirmation Card)
  if (fsmState === 'PREVIEW' && previewRoute) {
    const totalFare = previewRoute.farePerPassenger * passengerCount;
    const accessDistance = legMetrics.access?.distanceKm ?? previewOriginLandmark?.distanceKm;
    const accessMinutes = legMetrics.access?.minutes ?? previewOriginLandmark?.walkMinutes;
    const accessMode = legMetrics.access?.mode ?? previewOriginLandmark?.accessMode ?? 'WALKING';

    const exitDistance = legMetrics.exit?.distanceKm ?? previewLandmark?.distanceKm;
    const exitMinutes = legMetrics.exit?.minutes ?? previewRoute.walkingMinutesToLandmark;
    const exitMode = legMetrics.exit?.mode ?? previewLandmark?.accessMode ?? 'WALKING';

    return (
      <section className="space-y-4">
        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-2.5 rounded-xl text-xs">
            {errorMsg}
          </div>
        )}

        {/* Top 55% Interactive Map */}
        <div className="h-[360px] sm:h-[410px] w-full">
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
          />
        </div>

        {/* Bottom 45% Structured Trip Confirmation Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
          {usedDefaultFallback && !userCoords && !previewOriginLandmark && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>
                Browser GPS wasn’t shared yet — showing Metro from{' '}
                <strong>{previewRoute.origin.name}</strong>. Share GPS to highlight from your exact
                current location.
              </span>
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
                Use My GPS
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-100">
            <div className="min-w-0 flex-1">
              <p className="text-xs text-slate-500">
                Door-to-Door Transit · {previewRoute.stopCount} Metro Stops · ~
                {previewRoute.estimatedMinutes} min metro
                {accessMinutes
                  ? ` · ${accessMinutes} min ${accessMode === 'DRIVING' ? 'auto/cab' : 'walk'} to station`
                  : ''}
                {previewLandmark && exitMinutes
                  ? ` · ${exitMinutes} min ${exitMode === 'DRIVING' ? 'auto/cab' : 'walk'} exit`
                  : ''}
              </p>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900 mt-1 flex flex-wrap items-center gap-2">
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

              {/* Leg-by-leg Uber/Ola Journey Summary */}
              {(previewOriginLandmark || userCoords || previewLandmark) && (
                <div className="mt-2.5 flex flex-col gap-1.5 text-xs">
                  {(previewOriginLandmark || userCoords) && (
                    <div className="inline-flex items-center gap-2 text-emerald-800 font-medium">
                      {accessMode === 'DRIVING' ? (
                        <Car className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <LocateFixed className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                      )}
                      <span>
                        {previewOriginLandmark
                          ? `${previewOriginLandmark.name} → ${previewRoute.origin.name}`
                          : `Your Current Location → ${previewRoute.origin.name}`}
                        {accessDistance || accessMinutes
                          ? ` (${accessDistance ? `${accessDistance} km · ` : ''}${accessMinutes ? `${accessMinutes} min ${accessMode === 'DRIVING' ? 'auto/cab' : 'walk'}` : ''})`
                          : ''}
                      </span>
                    </div>
                  )}

                  {previewLandmark && (
                    <div className="inline-flex items-center gap-2 text-rose-800 font-medium">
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
              onClick={onResetToIdle}
              className="min-h-[40px] px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 transition-colors"
            >
              Change Route
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">Board Station</span>
              <select
                value={previewRoute.origin.id}
                onChange={(e) => handleManualOriginChange(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
              >
                {PUNE_METRO_STATIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.line === 'INTERCHANGE' ? 'Interchange' : s.line})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600">Exit Station</span>
              <select
                value={previewRoute.destination.id}
                onChange={(e) => handleManualDestChange(e.target.value)}
                className="mt-1.5 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
              >
                {PUNE_METRO_STATIONS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.line === 'INTERCHANGE' ? 'Interchange' : s.line})
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                Passengers
              </span>
              <select
                value={passengerCount}
                onChange={(e) => onPassengerCountChange(Number(e.target.value))}
                className="mt-1.5 w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-600"
              >
                {[1, 2, 3, 4, 5, 6].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'Passenger' : 'Passengers'}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-100">
            <div>
              <span className="text-xs text-slate-500 block">
                Exact Fare · ₹{previewRoute.farePerPassenger} × {passengerCount}
              </span>
              <span className="text-2xl font-bold font-mono text-slate-900 tabular-nums">
                ₹{totalFare}
              </span>
            </div>

            <button
              type="button"
              onClick={handleConfirmTicket}
              disabled={isIssuingTicket}
              className="min-h-[48px] px-6 py-3 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap transition-colors shadow-sm"
            >
              {isIssuingTicket ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Ticket className="w-4 h-4" />
              )}
              Confirm & Generate QR Ticket
            </button>
          </div>
        </div>
      </section>
    );
  }

  // STATE A — IDLE / MAP EXPLORER
  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
      <div className="lg:col-span-8 h-[360px] sm:h-[440px]">
        <PuneMetroMap
          selectedOriginId={originStationId}
          activeRoute={null}
          userCoords={userCoords}
          onSelectStation={handleStationClickOnMap}
          onLocateMe={handleDetectGps}
          isLocating={isLocating}
          quotaExceeded={quotaExceeded}
          onQuotaExceeded={onQuotaExceeded}
        />
      </div>

      <div className="lg:col-span-4 flex flex-col justify-between bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
        <div className="space-y-5">
          <div>
            <p className="text-xs text-slate-500">Pune Metro · Purple & Aqua Lines</p>
            <h2 className="text-xl font-bold text-slate-900 mt-1">Plan a Single-Command Trip</h2>
            <p className="text-sm text-slate-600 mt-1">
              Hold the voice button below in Marathi, Hindi, or English, or tap a destination.
            </p>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600">
                {userCoords ? 'Nearest Station (GPS Active)' : 'Origin Station'}
              </span>
              <button
                type="button"
                onClick={handleDetectGps}
                disabled={isLocating}
                className="text-xs font-medium text-emerald-700 hover:text-emerald-800 flex items-center gap-1 whitespace-nowrap"
              >
                {isLocating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
                {userCoords ? 'Refresh GPS' : 'Detect GPS'}
              </button>
            </div>
            <select
              value={originStation.id}
              onChange={(e) => onOriginChange(e.target.value)}
              className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
            >
              {PUNE_METRO_STATIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="pt-4 border-t border-slate-100">
            <span className="text-xs font-medium text-slate-600 flex items-center gap-1.5 mb-2.5">
              <Compass className="w-3.5 h-3.5 text-violet-600" />
              Quick-Tap Pune Landmarks
            </span>
            <div className="grid grid-cols-2 gap-2">
              {PUNE_LANDMARKS.slice(0, 4).map((lm) => (
                <button
                  key={lm.id}
                  type="button"
                  disabled={isPreviewLoading}
                  onClick={() => handleQuickLandmark(lm.name)}
                  className="min-h-[44px] px-3 py-2 text-left rounded-xl border border-slate-200 hover:border-violet-300 hover:bg-violet-50/60 transition-colors"
                >
                  <span className="block text-sm font-semibold text-slate-900 truncate">
                    {lm.name}
                  </span>
                  <span className="block text-[11px] text-slate-500 truncate">{lm.areaLabel}</span>
                </button>
              ))}
            </div>
          </div>

          {errorMsg && <p className="text-xs text-amber-800 bg-amber-50 p-2.5 rounded-lg">{errorMsg}</p>}
        </div>

        {recentTickets.length > 0 && (
          <div className="pt-4 mt-5 border-t border-slate-100">
            <p className="text-xs font-medium text-slate-500 mb-2">Recent QR Ticket</p>
            <button
              type="button"
              onClick={() => onTicketIssued(recentTickets[0])}
              className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 flex items-center justify-between text-left transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900 truncate">
                  {recentTickets[0].source_station} → {recentTickets[0].destination_station}
                </p>
                <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                  {recentTickets[0].qr_token} · ₹{recentTickets[0].total_fare}
                </p>
              </div>
              <span className="text-xs font-semibold text-violet-700 shrink-0 ml-2">View QR</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
