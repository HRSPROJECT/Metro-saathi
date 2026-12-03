import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, Loader2, Mic, Send, Square, X } from 'lucide-react';
import { findNearestStation, type ComputedRoute, type MetroStation } from '../data/puneMetro';
import type { FoundItemPublic } from '../lib/supabase';
import { TRANSLATIONS, type AppLang } from '../lib/i18n';
import { safeFetchJson } from '../lib/http';

export interface PlaceCandidate {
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
  source: 'places_api' | 'google_geocoding' | 'web_search' | 'osm_nominatim';
}

export interface RouteEndpointPoint {
  name: string;
  formattedAddress: string;
  lat: number;
  lng: number;
  walkMinutes?: number;
  accessMode?: 'WALKING' | 'DRIVING';
  distanceKm?: number;
}

export type CommandPayload =
  | {
      action_type: 'TRIP_PLAN';
      transcript: string;
      language_detected: 'en' | 'hi' | 'mr';
      passenger_count: number;
      originLandmark?: RouteEndpointPoint | null;
      landmark: RouteEndpointPoint | null;
      route: ComputedRoute;
      usedDefaultFallback?: boolean;
      webSources?: Array<{ title: string; uri: string }>;
      quotaExceeded?: boolean;
    }
  | {
      action_type: 'DISAMBIGUATE_PLACE';
      transcript: string;
      language_detected: 'en' | 'hi' | 'mr';
      field: 'destination' | 'origin';
      query: string;
      prompt: string;
      candidates: PlaceCandidate[];
      webSources: Array<{ title: string; uri: string }>;
      passenger_count: number;
      resolvedOrigin?: {
        station: MetroStation;
        originLandmark: RouteEndpointPoint | null;
        usedDefaultFallback?: boolean;
      };
      pendingDestinationText?: string;
      quotaExceeded?: boolean;
    }
  | {
      action_type: 'LOST_SEARCH';
      transcript: string;
      language_detected: 'en' | 'hi' | 'mr';
      query: string;
      items?: FoundItemPublic[];
      match: FoundItemPublic | null;
    }
  | {
      action_type: 'UNKNOWN';
      transcript: string;
      language_detected: 'en' | 'hi' | 'mr';
      hint?: string;
    };

interface CommandBarProps {
  lang: AppLang;
  originStationId: string;
  userCoords: { lat: number; lng: number } | null;
  onUserCoordsDetected?: (coords: { lat: number; lng: number }, nearestStationId: string) => void;
  onCommandResult: (payload: CommandPayload) => void;
  onQuotaExceeded?: () => void;
}

const PRESET_EXAMPLES = [
  'I want to go to Ramwadi',
  'Take me to Phoenix Mall',
  'From Shaniwar Wada to Ramwadi',
  'Lost blue Wildcraft bag',
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to encode audio.'));
    reader.readAsDataURL(blob);
  });
}

async function tryGetFreshGps(): Promise<{ lat: number; lng: number } | null> {
  if (!navigator.geolocation) return null;
  try {
    if (navigator.permissions) {
      const perm = await navigator.permissions.query({ name: 'geolocation' });
      if (perm.state === 'denied') return null;
    }
  } catch {
    // Ignore permissions API errors and attempt geolocation directly
  }

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 3500, maximumAge: 60000 }
    );
  });
}

function pickSupportedAudioMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue
    }
  }
  return undefined;
}

export default function CommandBar({
  lang,
  originStationId,
  userCoords,
  onUserCoordsDetected,
  onCommandResult,
  onQuotaExceeded,
}: CommandBarProps) {
  const t = TRANSLATIONS[lang].command;
  const [micState, setMicState] = useState<'IDLE' | 'REQUESTING' | 'RECORDING' | 'PROCESSING'>(
    'IDLE'
  );
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showTextBar, setShowTextBar] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [unknownBanner, setUnknownBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pointerHeldRef = useRef(false);
  const recordingStartAtRef = useRef(0);
  const cancelDiscardRef = useRef(false);
  const textInputRef = useRef<HTMLInputElement | null>(null);

  // Elapsed timer + 15s safety stop while recording
  useEffect(() => {
    if (micState !== 'RECORDING') {
      setElapsedSec(0);
      return;
    }
    const interval = window.setInterval(() => {
      const secs = Math.floor((Date.now() - recordingStartAtRef.current) / 1000);
      setElapsedSec(secs);
      if (secs >= 15) {
        stopAndSendRecording();
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [micState]);

  // Cleanup active media stream on unmount
  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const dispatchCommand = async (body: Record<string, unknown>) => {
    setMicState('PROCESSING');
    setErrorMsg(null);
    setUnknownBanner(null);
    try {
      let coords = userCoords;
      let effectiveOriginId = originStationId;

      if (!coords) {
        const fresh = await tryGetFreshGps();
        if (fresh) {
          coords = fresh;
          const nearest = findNearestStation(fresh.lat, fresh.lng);
          effectiveOriginId = nearest.station.id;
          onUserCoordsDetected?.(fresh, nearest.station.id);
        }
      }

      const { ok, data, error } = await safeFetchJson<CommandPayload & { error?: string }>('/api/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...body,
          originStationId: effectiveOriginId,
          userLat: coords?.lat,
          userLng: coords?.lng,
        }),
      });
      if (!ok || !data) {
        throw new Error(error || 'Command parsing failed.');
      }
      if ('quotaExceeded' in data && data.quotaExceeded) {
        onQuotaExceeded?.();
      }
      if (data.action_type === 'UNKNOWN') {
        setUnknownBanner(
          data.hint ||
            "Couldn't catch that command. Try saying 'I want to go to Ramwadi' or 'Take me to Phoenix Mall'."
        );
      }
      onCommandResult(data as CommandPayload);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reach voice parser.');
    } finally {
      setMicState('IDLE');
    }
  };

  const stopAndSendRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state === 'recording') {
      try {
        rec.requestData();
      } catch {
        // Ignore if browser doesn't support requestData before stop
      }
      rec.stop();
    }
  };

  const cancelRecording = () => {
    cancelDiscardRef.current = true;
    pointerHeldRef.current = false;
    const rec = recorderRef.current;
    if (rec && rec.state === 'recording') {
      rec.stop();
    } else {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setMicState('IDLE');
    }
  };

  // Global pointerup handler so releasing anywhere outside the button still stops Hold-to-Speak
  useEffect(() => {
    const onGlobalPointerUp = () => {
      if (!pointerHeldRef.current) return;
      pointerHeldRef.current = false;
      // Only auto-stop on release if the user actually held down >= 450ms while recording.
      // Quick taps (<450ms) transition cleanly into Tap-to-Speak ("Listening... Tap to Send").
      if (
        micState === 'RECORDING' &&
        Date.now() - recordingStartAtRef.current >= 450
      ) {
        stopAndSendRecording();
      }
    };
    window.addEventListener('pointerup', onGlobalPointerUp);
    window.addEventListener('pointercancel', onGlobalPointerUp);
    return () => {
      window.removeEventListener('pointerup', onGlobalPointerUp);
      window.removeEventListener('pointercancel', onGlobalPointerUp);
    };
  }, [micState]);

  const startRecordingSession = async () => {
    setErrorMsg(null);
    setUnknownBanner(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setShowTextBar(true);
      setErrorMsg('Microphone recording is unavailable in this browser. Type your command below.');
      window.setTimeout(() => textInputRef.current?.focus(), 50);
      return;
    }

    setMicState('REQUESTING');
    cancelDiscardRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const chosenMime = pickSupportedAudioMime();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);
      recorderRef.current = recorder;

      const resolvedMime = (recorder.mimeType || chosenMime || 'audio/webm').split(';')[0];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;

        const chunks = chunksRef.current;
        chunksRef.current = [];

        if (cancelDiscardRef.current) {
          cancelDiscardRef.current = false;
          setMicState('IDLE');
          return;
        }

        const audioBlob = new Blob(chunks, { type: resolvedMime });
        if (audioBlob.size < 350) {
          setMicState('IDLE');
          setUnknownBanner(
            "No audio captured — tap the mic button once, speak your command, then tap Send."
          );
          return;
        }

        const audioBase64 = await blobToBase64(audioBlob);
        await dispatchCommand({
          audioBase64,
          mimeType: resolvedMime,
        });
      };

      recordingStartAtRef.current = Date.now();
      recorder.start(150);
      setMicState('RECORDING');
    } catch (err: any) {
      pointerHeldRef.current = false;
      setMicState('IDLE');
      setShowTextBar(true);
      const errName = String(err?.name || '');
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setErrorMsg(
          'Microphone permission was blocked. Allow mic access in your browser bar or type below.'
        );
      } else if (errName === 'NotFoundError') {
        setErrorMsg('No microphone hardware found. Type your command or tap a preset below.');
      } else {
        setErrorMsg('Could not access microphone. Type your command below.');
      }
      window.setTimeout(() => textInputRef.current?.focus(), 50);
    }
  };

  const handleMicPointerDown = () => {
    if (micState === 'PROCESSING' || micState === 'REQUESTING') return;
    if (micState === 'RECORDING') {
      pointerHeldRef.current = false;
      stopAndSendRecording();
      return;
    }
    pointerHeldRef.current = true;
    void startRecordingSession();
  };

  const handleTextSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || micState === 'PROCESSING') return;
    setTextInput('');
    await dispatchCommand({ text: trimmed });
  };

  const isBusy = micState === 'PROCESSING' || micState === 'REQUESTING';

  return (
    <div className="fixed bottom-4 left-0 right-0 z-40 pointer-events-none px-4">
      <div className="max-w-2xl mx-auto flex flex-col items-center gap-2 pointer-events-auto">
        {unknownBanner && (
          <div className="w-full bg-white border border-slate-200 rounded-xl shadow-lg p-3 flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs sm:text-sm font-medium text-slate-800">{unknownBanner}</p>
              <button
                type="button"
                onClick={() => setUnknownBanner(null)}
                aria-label="Dismiss hint"
                className="p-1 text-slate-400 hover:text-slate-700 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_EXAMPLES.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => dispatchCommand({ text: preset })}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg border border-violet-200 transition-colors whitespace-nowrap"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="w-full bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2 shadow-sm">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss error"
              className="p-1 hover:text-amber-950"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {showTextBar && (
          <form
            onSubmit={handleTextSubmit}
            className="w-full flex items-center gap-2 bg-white border border-slate-200 rounded-xl p-1.5 shadow-lg"
          >
            <input
              ref={textInputRef}
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={t.placeholder}
              className="flex-1 min-h-[40px] px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={micState === 'PROCESSING' || !textInput.trim()}
              className="min-h-[40px] px-4 rounded-lg bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Send className="w-3.5 h-3.5" />
              {t.run}
            </button>
          </form>
        )}

        <div className="flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-1.5 bg-slate-950/95 backdrop-blur-md text-white p-1.5 rounded-2xl shadow-2xl border border-slate-800 ring-1 ring-white/10">
            <button
              type="button"
              onPointerDown={handleMicPointerDown}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleMicPointerDown();
                }
              }}
              disabled={isBusy}
              className={`min-h-[46px] px-5 rounded-xl font-semibold text-sm flex items-center gap-2.5 transition-all select-none touch-none whitespace-nowrap ${
                micState === 'RECORDING'
                  ? 'bg-rose-600 hover:bg-rose-500 text-white ring-4 ring-rose-400/35'
                  : 'bg-violet-600 hover:bg-violet-500 text-white shadow-sm'
              } disabled:opacity-70`}
            >
              {micState === 'PROCESSING' || micState === 'REQUESTING' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : micState === 'RECORDING' ? (
                <Square className="w-3.5 h-3.5 fill-current animate-pulse" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
              <span>
                {micState === 'PROCESSING'
                  ? t.processingLabel
                  : micState === 'REQUESTING'
                    ? t.startingMic
                    : micState === 'RECORDING'
                      ? `${t.listeningLabel} (${elapsedSec}s)`
                      : t.tapHoldLabel}
              </span>
            </button>

            {micState === 'RECORDING' ? (
              <button
                type="button"
                onClick={cancelRecording}
                title="Cancel recording"
                aria-label="Cancel voice recording"
                className="min-h-[46px] min-w-[46px] rounded-xl flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowTextBar((prev) => !prev)}
                title="Type command instead"
                aria-label="Toggle text command input"
                className={`min-h-[46px] min-w-[46px] rounded-xl flex items-center justify-center transition-colors ${
                  showTextBar
                    ? 'bg-slate-800 text-cyan-300 ring-1 ring-cyan-500/40'
                    : 'bg-slate-900 hover:bg-slate-800 text-slate-300'
                }`}
              >
                <Keyboard className="w-4 h-4" />
              </button>
            )}
          </div>
          {micState === 'IDLE' && !showTextBar && (
            <span className="text-[11px] font-medium text-slate-600 bg-white/95 backdrop-blur-sm px-2.5 py-0.5 rounded-md border border-slate-200/90 shadow-sm">
              {t.helperBadge}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
