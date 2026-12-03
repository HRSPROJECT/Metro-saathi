import React, { useRef, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  Mic,
  PackageSearch,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react';
import type { FoundItemPublic } from '../lib/supabase';

export type LostFoundState = 'SEARCH' | 'SECURITY_GATE' | 'VERIFIED_PASS' | 'NO_MATCH';

interface LostFoundFlowProps {
  fsmState: LostFoundState;
  lastQuery: string;
  matchedItem: FoundItemPublic | null;
  verifiedItem: FoundItemPublic | null;
  onSearchResult: (query: string, match: FoundItemPublic | null) => void;
  onVerified: (item: FoundItemPublic) => void;
  onReset: () => void;
}

const SAMPLE_SEARCHES = [
  'Blue Wildcraft backpack',
  'Black leather wallet',
  'Orange earbuds case',
  'Silver steel water bottle',
];

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Audio encoding failed.'));
    reader.readAsDataURL(blob);
  });
}

export default function LostFoundFlow({
  fsmState,
  lastQuery,
  matchedItem,
  verifiedItem,
  onSearchResult,
  onVerified,
  onReset,
}: LostFoundFlowProps) {
  const [searchText, setSearchText] = useState(lastQuery);
  const [answerText, setAnswerText] = useState('');
  const [attemptsRemaining, setAttemptsRemaining] = useState(2);
  const [lockedOutMessage, setLockedOutMessage] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isRecordingAnswer, setIsRecordingAnswer] = useState(false);
  const [alertSaved, setAlertSaved] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const sessionKeyRef = useRef(`sess-${Date.now()}`);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const handleSearch = async (queryOverride?: string) => {
    const query = (queryOverride ?? searchText).trim();
    if (!query || isSearching) return;
    setIsSearching(true);
    setFeedbackMsg(null);
    setLockedOutMessage(null);
    setAttemptsRemaining(2);
    setAnswerText('');
    setAlertSaved(false);
    setImgFailed(false);

    try {
      const res = await fetch('/api/lost-found/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Search failed.');
      onSearchResult(query, data.match ?? null);
    } catch (err: any) {
      setFeedbackMsg(err?.message || 'Unable to search lost items.');
    } finally {
      setIsSearching(false);
    }
  };

  const handleVerifyAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matchedItem || !answerText.trim() || isVerifying || lockedOutMessage) return;
    setIsVerifying(true);
    setFeedbackMsg(null);

    try {
      const res = await fetch('/api/lost-found/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: matchedItem.id,
          answer: answerText.trim(),
          sessionKey: sessionKeyRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Verification request failed.');

      if (data.verified && data.item) {
        onVerified(data.item);
      } else {
        setAttemptsRemaining(data.attemptsRemaining ?? 0);
        if (data.lockedOut) {
          setLockedOutMessage(
            data.message || `Visit ${matchedItem.station_name} Helpdesk with ID.`
          );
        } else {
          setFeedbackMsg(data.message || 'Answer did not match. 1 attempt remaining.');
        }
      }
    } catch (err: any) {
      setFeedbackMsg(err?.message || 'Could not verify ownership.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleAnswerMicToggle = async () => {
    if (isRecordingAnswer) {
      if (recorderRef.current?.state === 'recording') {
        recorderRef.current.stop();
      }
      setIsRecordingAnswer(false);
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setFeedbackMsg('Microphone unavailable. Please type your short answer.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];
        if (blob.size < 800) return;

        try {
          const audioBase64 = await blobToBase64(blob);
          const res = await fetch('/api/lost-found/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType }),
          });
          const data = await res.json();
          if (res.ok && data.transcript) {
            setAnswerText(data.transcript);
          }
        } catch {
          setFeedbackMsg('Could not transcribe audio. Type your short answer.');
        }
      };

      recorder.start();
      setIsRecordingAnswer(true);
    } catch {
      setFeedbackMsg('Microphone permission denied. Type your short answer.');
    }
  };

  const handleSaveAlert = async () => {
    try {
      const res = await fetch('/api/lost-found/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: lastQuery || searchText }),
      });
      if (res.ok) setAlertSaved(true);
    } catch {
      setFeedbackMsg('Could not save alert right now.');
    }
  };

  const handleFullReset = () => {
    setSearchText('');
    setAnswerText('');
    setFeedbackMsg(null);
    setLockedOutMessage(null);
    setAttemptsRemaining(2);
    setAlertSaved(false);
    setImgFailed(false);
    sessionKeyRef.current = `sess-${Date.now()}`;
    onReset();
  };

  // STATE 3 — VERIFIED CLAIM PASS (TERMINAL STATE)
  if (fsmState === 'VERIFIED_PASS' && verifiedItem) {
    return (
      <section className="max-w-3xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Ownership Verified · Ready for Collection
            </p>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
              {verifiedItem.primary_color} {verifiedItem.category}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {verifiedItem.station_name} · {verifiedItem.counter_location || 'Station Helpdesk'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleFullReset}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium whitespace-nowrap transition-colors"
          >
            Done
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 pt-6 items-center">
          <div className="md:col-span-6 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 aspect-[4/3] flex items-center justify-center">
            {verifiedItem.image_url && !imgFailed ? (
              <img
                src={verifiedItem.image_url}
                alt={`${verifiedItem.primary_color} ${verifiedItem.category}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="p-6 text-center text-slate-500">
                <PackageSearch className="w-10 h-10 mx-auto mb-2 text-slate-400" />
                <p className="text-sm font-medium text-slate-700">
                  {verifiedItem.primary_color} {verifiedItem.category}
                </p>
              </div>
            )}
          </div>

          <div className="md:col-span-6 space-y-5">
            <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center">
              <span className="text-xs font-medium text-slate-500 flex items-center justify-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-violet-600" />
                4-Digit Station Claim OTP
              </span>
              <p className="text-4xl font-bold font-mono tracking-[0.25em] text-slate-900 mt-2 tabular-nums">
                {verifiedItem.claim_otp}
              </p>
            </div>

            <div className="space-y-2 text-sm text-slate-700">
              <p className="flex items-start gap-2">
                <MapPin className="w-4 h-4 text-cyan-600 shrink-0 mt-0.5" />
                <span>
                  Collect at{' '}
                  <strong className="font-semibold text-slate-900">
                    {verifiedItem.counter_location || `${verifiedItem.station_name} Helpdesk`}
                  </strong>
                  .
                </span>
              </p>
              <p className="text-xs text-slate-500">
                Show this Claim OTP and a valid government ID to the station staff officer to mark the item claimed.
              </p>
            </div>

            <button
              type="button"
              onClick={handleFullReset}
              className="w-full min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      </section>
    );
  }

  // STATE 2 — MATCH FOUND / SECURITY GATE
  if (fsmState === 'SECURITY_GATE' && matchedItem) {
    return (
      <section className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm">
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <p className="text-xs font-medium text-violet-700 flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" />
              Anti-Theft Verification Gate · Photo Locked
            </p>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              Potential Match at {matchedItem.station_name}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              {matchedItem.category} · {matchedItem.primary_color}
            </p>
          </div>

          <button
            type="button"
            onClick={handleFullReset}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Search
          </button>
        </div>

        <div className="py-5 space-y-5">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-sm text-slate-700">{matchedItem.public_summary}</p>
          </div>

          {lockedOutMessage ? (
            <div className="p-5 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
              <div className="flex items-start gap-2.5 text-amber-900">
                <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold">Manual Helpdesk Verification Required</h3>
                  <p className="text-sm mt-1">{lockedOutMessage}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleFullReset}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium transition-colors"
              >
                Done
              </button>
            </div>
          ) : (
            <form onSubmit={handleVerifyAnswer} className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-sm font-semibold text-slate-900">
                    {matchedItem.verification_question}
                  </label>
                  <span className="text-xs text-slate-500 font-mono tabular-nums shrink-0">
                    {attemptsRemaining} {attemptsRemaining === 1 ? 'attempt' : 'attempts'} left
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    placeholder="Enter 1-3 word detail (e.g. red bicycle keychain)"
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
                  />
                  <button
                    type="button"
                    onClick={handleAnswerMicToggle}
                    title={isRecordingAnswer ? 'Stop recording answer' : 'Speak short answer'}
                    aria-label="Speak verification answer"
                    className={`min-h-[44px] min-w-[44px] rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                      isRecordingAnswer
                        ? 'bg-violet-600 border-violet-600 text-white'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
                    }`}
                  >
                    <Mic className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {feedbackMsg && (
                <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                  {feedbackMsg}
                </p>
              )}

              <button
                type="submit"
                disabled={isVerifying || !answerText.trim()}
                className="w-full min-h-[46px] rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
              >
                {isVerifying && <Loader2 className="w-4 h-4 animate-spin" />}
                Verify Ownership
              </button>
            </form>
          )}
        </div>
      </section>
    );
  }

  // STATE 4 — NO MATCH FOUND (TERMINAL STATE)
  if (fsmState === 'NO_MATCH') {
    return (
      <section className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm text-center space-y-5">
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
          <PackageSearch className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-slate-900">No matching item logged yet</h2>
          <p className="text-sm text-slate-600 mt-1.5">
            No unclaimed item matched <strong className="text-slate-900">“{lastQuery}”</strong>. Station staff log recovered items continuously throughout the day.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={handleSaveAlert}
            disabled={alertSaved}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-emerald-600 text-white text-sm font-semibold flex items-center gap-2 transition-colors"
          >
            {alertSaved ? <CheckCircle2 className="w-4 h-4" /> : <BellRing className="w-4 h-4" />}
            {alertSaved ? 'Alert Saved' : 'Save Alert'}
          </button>

          <button
            type="button"
            onClick={handleFullReset}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium flex items-center gap-2 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            Reset
          </button>
        </div>
      </section>
    );
  }

  // STATE 1 — SEARCH TRIGGER
  return (
    <section className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
      <div>
        <p className="text-xs text-slate-500">Pune Metro Lost & Found · Privacy-Protected Matching</p>
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 mt-1">
          Find a Lost Belonging
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Describe what you misplaced using the voice button below or enter a single search line.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSearch();
        }}
        className="flex flex-col sm:flex-row gap-2.5"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="e.g. Blue Wildcraft backpack or black wallet"
            className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-600"
          />
        </div>
        <button
          type="submit"
          disabled={isSearching || !searchText.trim()}
          className="min-h-[46px] px-5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
        >
          {isSearching && <Loader2 className="w-4 h-4 animate-spin" />}
          Search Log
        </button>
      </form>

      {feedbackMsg && <p className="text-xs text-red-700">{feedbackMsg}</p>}

      <div className="pt-4 border-t border-slate-100">
        <p className="text-xs font-medium text-slate-500 mb-2.5">Quick Test Queries</p>
        <div className="flex flex-wrap gap-2">
          {SAMPLE_SEARCHES.map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setSearchText(sample);
                handleSearch(sample);
              }}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 hover:border-violet-300 hover:bg-violet-50/60 text-xs font-medium text-slate-700 transition-colors"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
