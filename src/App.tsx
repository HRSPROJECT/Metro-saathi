import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { UserCheck } from 'lucide-react';
import { findNearestStation, type ComputedRoute } from './data/puneMetro';
import {
  isSupabaseConfigured,
  signOutSupabase,
  supabase,
  type FoundItemPublic,
  type TicketRecord,
  type UserRole,
} from './lib/supabase';
import CommandBar, { type CommandPayload, type RouteEndpointPoint } from './components/CommandBar';
import TripFlow, {
  type DisambiguationState,
  type OriginPoint,
  type TripFsmState,
} from './components/TripFlow';
import LostFoundFlow, { type LostFoundState } from './components/LostFoundFlow';
import StaffDashboard from './components/StaffDashboard';
import AuthModal from './components/AuthModal';

type ActiveTab = 'TRIP' | 'LOST_FOUND' | 'STAFF';

export default function App() {
  // Role & Auth state (supports 1-click Hackathon Judge Role Switcher + Supabase Auth)
  const [role, setRole] = useState<UserRole>('commuter');
  const [activeTab, setActiveTab] = useState<ActiveTab>('TRIP');
  const [userProfile, setUserProfile] = useState({
    id: 'demo-commuter-01',
    email: 'commuter@punemetro.demo',
    fullName: 'Pune Commuter',
  });
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Google Maps Demo Key Quota Banner State (Tier 1 & Tier 2)
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Trip FSM State (State A: IDLE -> State B: PREVIEW -> State C: ACTIVE_TICKET)
  const [tripState, setTripState] = useState<TripFsmState>('IDLE');
  const [originStationId, setOriginStationId] = useState('vanaz');
  const [userCoords, setUserCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [previewOriginLandmark, setPreviewOriginLandmark] = useState<OriginPoint | null>(null);
  const [previewRoute, setPreviewRoute] = useState<ComputedRoute | null>(null);
  const [previewLandmark, setPreviewLandmark] = useState<RouteEndpointPoint | null>(null);
  const [usedDefaultFallback, setUsedDefaultFallback] = useState(false);
  const [webSources, setWebSources] = useState<Array<{ title: string; uri: string }>>([]);
  const [disambiguation, setDisambiguation] = useState<DisambiguationState | null>(null);
  const [passengerCount, setPassengerCount] = useState(1);
  const [activeTicket, setActiveTicket] = useState<TicketRecord | null>(null);
  const [recentTickets, setRecentTickets] = useState<TicketRecord[]>([]);

  // Lost & Found FSM State (State 1: SEARCH -> State 2: SECURITY_GATE -> State 3: VERIFIED_PASS | State 4: NO_MATCH)
  const [lostState, setLostState] = useState<LostFoundState>('SEARCH');
  const [lostQuery, setLostQuery] = useState('');
  const [matchedItem, setMatchedItem] = useState<FoundItemPublic | null>(null);
  const [verifiedItem, setVerifiedItem] = useState<FoundItemPublic | null>(null);

  // Listen to Tier 1 Maps Quota events
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Load recent tickets for current user
  useEffect(() => {
    fetch(`/api/tickets?userId=${encodeURIComponent(userProfile.id)}`)
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.tickets)) setRecentTickets(d.tickets);
      })
      .catch(() => {});
  }, [userProfile.id]);

  // Sync Supabase Auth session when configured
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user) {
        setUserProfile({
          id: data.user.id,
          email: data.user.email || '',
          fullName: (data.user.user_metadata?.full_name as string) || 'Commuter',
        });
      }
    });
  }, []);

  // Silently hydrate GPS nearest station if browser permission is already granted
  useEffect(() => {
    if (!navigator.geolocation || !navigator.permissions) return;
    navigator.permissions
      .query({ name: 'geolocation' })
      .then((perm) => {
        if (perm.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
              setUserCoords(coords);
              setOriginStationId(findNearestStation(coords.lat, coords.lng).station.id);
            },
            () => {},
            { timeout: 5000 }
          );
        }
      })
      .catch(() => {});
  }, []);

  const handleRoleSwitch = (nextRole: UserRole) => {
    setRole(nextRole);
    if (nextRole === 'staff') {
      setActiveTab('STAFF');
    } else if (activeTab === 'STAFF') {
      setActiveTab('TRIP');
    }
  };

  const handleOneShotCommand = (payload: CommandPayload) => {
    if (payload.action_type === 'DISAMBIGUATE_PLACE') {
      setActiveTab('TRIP');
      if (payload.resolvedOrigin?.station?.id) {
        setOriginStationId(payload.resolvedOrigin.station.id);
      }
      setDisambiguation({
        field: payload.field,
        query: payload.query,
        prompt: payload.prompt,
        candidates: payload.candidates,
        webSources: payload.webSources,
        passengerCount: payload.passenger_count,
        resolvedOrigin: payload.resolvedOrigin,
        pendingDestinationText: payload.pendingDestinationText,
      });
      setPreviewRoute(null);
      setActiveTicket(null);
      setTripState('DISAMBIGUATE');
      return;
    }

    if (payload.action_type === 'TRIP_PLAN') {
      setActiveTab('TRIP');
      setOriginStationId(payload.route.origin.id);
      setPreviewOriginLandmark(payload.originLandmark ?? null);
      setPreviewRoute(payload.route);
      setPreviewLandmark(payload.landmark ?? null);
      setUsedDefaultFallback(Boolean(payload.usedDefaultFallback));
      setWebSources(payload.webSources ?? []);
      setDisambiguation(null);
      setPassengerCount(payload.passenger_count);
      setActiveTicket(null);
      setTripState('PREVIEW');
      return;
    }

    if (payload.action_type === 'LOST_SEARCH') {
      setActiveTab('LOST_FOUND');
      setLostQuery(payload.query);
      if (payload.match) {
        if (payload.match.status === 'VERIFIED' && payload.match.claim_otp) {
          setVerifiedItem(payload.match);
          setMatchedItem(null);
          setLostState('VERIFIED_PASS');
        } else {
          setMatchedItem(payload.match);
          setVerifiedItem(null);
          setLostState('SECURITY_GATE');
        }
      } else {
        setMatchedItem(null);
        setVerifiedItem(null);
        setLostState('NO_MATCH');
      }
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Tier 2 Google Maps Platform Demo Key Quota Banner */}
      {quotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* 3-Zone Top Bar Contract (Deep Slate #0F172A) */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setRole('commuter');
              setActiveTab('TRIP');
              setTripState('IDLE');
            }}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            MetroFlow Pune
          </a>

          {/* Zone 2: Concise Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => {
                if (role === 'staff') setRole('commuter');
                setActiveTab('TRIP');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'TRIP'
                  ? 'border-violet-400 text-white'
                  : 'border-transparent text-slate-300 hover:text-white'
              }`}
            >
              Book & Route
            </button>

            <button
              type="button"
              onClick={() => {
                if (role === 'staff') setRole('commuter');
                setActiveTab('LOST_FOUND');
              }}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'LOST_FOUND'
                  ? 'border-cyan-400 text-white'
                  : 'border-transparent text-slate-300 hover:text-white'
              }`}
            >
              Lost & Found
            </button>

            {role === 'staff' && (
              <button
                type="button"
                onClick={() => setActiveTab('STAFF')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'STAFF'
                    ? 'border-violet-400 text-white'
                    : 'border-transparent text-slate-300 hover:text-white'
                }`}
              >
                Station Desk
              </button>
            )}
          </nav>

          {/* Zone 3: 1-Click Judge Role Switcher + Account */}
          <div className="flex items-center gap-3 shrink-0">
            <div
              className="flex items-center bg-slate-800 rounded-lg p-0.5 border border-slate-700"
              role="group"
              aria-label="Judge Role Switcher"
            >
              <button
                type="button"
                onClick={() => handleRoleSwitch('commuter')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  role === 'commuter'
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Commuter
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('staff')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  role === 'staff'
                    ? 'bg-cyan-500 text-slate-950 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Staff
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (isSupabaseConfigured && userProfile.email !== 'commuter@punemetro.demo') {
                  signOutSupabase();
                  setUserProfile({
                    id: 'demo-commuter-01',
                    email: 'commuter@punemetro.demo',
                    fullName: 'Pune Commuter',
                  });
                } else {
                  setAuthModalOpen(true);
                }
              }}
              className="hidden sm:inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors"
            >
              <UserCheck className="w-3.5 h-3.5 text-cyan-400" />
              {userProfile.fullName === 'Pune Commuter' ? 'Sign In' : userProfile.fullName}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Tab Switcher (kept inline below header to preserve 15% sticky budget) */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (role === 'staff') setRole('commuter');
            setActiveTab('TRIP');
          }}
          className={`flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'TRIP'
              ? 'bg-violet-600 text-white'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          Book & Route
        </button>
        <button
          type="button"
          onClick={() => {
            if (role === 'staff') setRole('commuter');
            setActiveTab('LOST_FOUND');
          }}
          className={`flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'LOST_FOUND'
              ? 'bg-cyan-600 text-white'
              : 'bg-slate-100 text-slate-700'
          }`}
        >
          Lost & Found
        </button>
        {role === 'staff' && (
          <button
            type="button"
            onClick={() => setActiveTab('STAFF')}
            className={`flex-1 min-h-[40px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'STAFF'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700'
            }`}
          >
            Station Desk
          </button>
        )}
      </div>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-28">
        <AnimatePresence mode="wait">
          {activeTab === 'TRIP' && (
            <motion.div
              key={`trip-${tripState}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              <TripFlow
                fsmState={tripState}
                originStationId={originStationId}
                userCoords={userCoords}
                previewOriginLandmark={previewOriginLandmark}
                previewRoute={previewRoute}
                previewLandmark={previewLandmark}
                usedDefaultFallback={usedDefaultFallback}
                webSources={webSources}
                disambiguation={disambiguation}
                passengerCount={passengerCount}
                activeTicket={activeTicket}
                recentTickets={recentTickets}
                userId={userProfile.id}
                quotaExceeded={quotaExceeded}
                onQuotaExceeded={() => setQuotaExceeded(true)}
                onOriginChange={setOriginStationId}
                onUserCoordsDetected={(coords, nearestId) => {
                  setUserCoords(coords);
                  setOriginStationId(nearestId);
                }}
                onEnterPreview={({
                  route,
                  originLandmark,
                  landmark,
                  passengerCount: pax,
                  usedDefaultFallback: fallbackFlag,
                  webSources: sources,
                }) => {
                  setPreviewRoute(route);
                  setPreviewOriginLandmark(originLandmark ?? null);
                  setPreviewLandmark(landmark);
                  setUsedDefaultFallback(Boolean(fallbackFlag));
                  setWebSources(sources ?? []);
                  setDisambiguation(null);
                  setPassengerCount(pax);
                  setActiveTicket(null);
                  setTripState('PREVIEW');
                }}
                onEnterDisambiguate={(state) => {
                  setDisambiguation(state);
                  setPreviewRoute(null);
                  setActiveTicket(null);
                  setTripState('DISAMBIGUATE');
                }}
                onPassengerCountChange={setPassengerCount}
                onTicketIssued={(ticket) => {
                  setActiveTicket(ticket);
                  setRecentTickets((prev) => [
                    ticket,
                    ...prev.filter((t) => t.id !== ticket.id),
                  ]);
                  setTripState('ACTIVE_TICKET');
                }}
                onResetToIdle={() => {
                  setPreviewRoute(null);
                  setPreviewOriginLandmark(null);
                  setPreviewLandmark(null);
                  setUsedDefaultFallback(false);
                  setWebSources([]);
                  setDisambiguation(null);
                  setActiveTicket(null);
                  setTripState('IDLE');
                }}
              />
            </motion.div>
          )}

          {activeTab === 'LOST_FOUND' && (
            <motion.div
              key={`lost-${lostState}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              <LostFoundFlow
                fsmState={lostState}
                lastQuery={lostQuery}
                matchedItem={matchedItem}
                verifiedItem={verifiedItem}
                onSearchResult={(query, match) => {
                  setLostQuery(query);
                  if (match) {
                    if (match.status === 'VERIFIED' && match.claim_otp) {
                      setVerifiedItem(match);
                      setMatchedItem(null);
                      setLostState('VERIFIED_PASS');
                    } else {
                      setMatchedItem(match);
                      setVerifiedItem(null);
                      setLostState('SECURITY_GATE');
                    }
                  } else {
                    setMatchedItem(null);
                    setVerifiedItem(null);
                    setLostState('NO_MATCH');
                  }
                }}
                onVerified={(item) => {
                  setVerifiedItem(item);
                  setLostState('VERIFIED_PASS');
                }}
                onReset={() => {
                  setLostQuery('');
                  setMatchedItem(null);
                  setVerifiedItem(null);
                  setLostState('SEARCH');
                }}
              />
            </motion.div>
          )}

          {activeTab === 'STAFF' && (
            <motion.div
              key="staff-desk"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              <StaffDashboard staffId={userProfile.id} />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* One-Shot Floating Command Bar (Commuter Views) */}
      {activeTab !== 'STAFF' && (
        <CommandBar
          originStationId={originStationId}
          userCoords={userCoords}
          onUserCoordsDetected={(coords, nearestId) => {
            setUserCoords(coords);
            setOriginStationId(nearestId);
          }}
          onCommandResult={handleOneShotCommand}
          onQuotaExceeded={() => setQuotaExceeded(true)}
        />
      )}

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(user) => setUserProfile(user)}
      />
    </div>
  );
}
