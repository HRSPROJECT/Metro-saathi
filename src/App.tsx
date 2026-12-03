import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Globe, LogOut, UserCheck } from 'lucide-react';
import { findNearestStation, type ComputedRoute } from './data/puneMetro';
import {
  isSupabaseConfigured,
  signOutSupabase,
  supabase,
  type FoundItemPublic,
  type LostClaimRequest,
} from './lib/supabase';
import { TRANSLATIONS, type AppLang } from './lib/i18n';
import CommandBar, { type CommandPayload, type RouteEndpointPoint } from './components/CommandBar';
import TripFlow, {
  type DisambiguationState,
  type OriginPoint,
  type TripFsmState,
} from './components/TripFlow';
import LostFoundFlow, { type LostFoundState } from './components/LostFoundFlow';
import StaffDashboard, { type StaffAuthSession } from './components/StaffDashboard';
import AdminDashboard, { type AdminAuthSession } from './components/AdminDashboard';
import AuthModal, { type UnifiedAuthResult } from './components/AuthModal';

type ActiveTab = 'TRIP' | 'LOST_FOUND' | 'STAFF' | 'ADMIN';

const LANG_OPTIONS: { code: AppLang; label: string }[] = [
  { code: 'en', label: 'EN' },
  { code: 'mr', label: 'मराठी' },
  { code: 'hi', label: 'हिं' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('TRIP');
  const [lang, setLang] = useState<AppLang>('en');
  const t = TRANSLATIONS[lang].nav;

  // Auth sessions kept strictly in React memory (never persisted to browser storage)
  const [userProfile, setUserProfile] = useState({
    id: 'demo-commuter-01',
    email: 'commuter@punemetro.demo',
    fullName: 'Pune Commuter',
    isAuthenticated: false,
  });
  const [, setCommuterToken] = useState<string | null>(null);
  const [staffAuth, setStaffAuth] = useState<StaffAuthSession | null>(null);
  const [adminAuth, setAdminAuth] = useState<AdminAuthSession | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  // Google Maps Demo Key Quota Banner State
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  // Trip FSM State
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

  // Lost & Found FSM State (Privacy-first Station Directory + Online Pre-Claim -> Physical Station Verification)
  const [lostState, setLostState] = useState<LostFoundState>('BROWSE');
  const [lostQuery, setLostQuery] = useState('');
  const [lostItems, setLostItems] = useState<FoundItemPublic[]>([]);
  const [selectedLostItem, setSelectedLostItem] = useState<FoundItemPublic | null>(null);
  const [submittedClaim, setSubmittedClaim] = useState<LostClaimRequest | null>(null);

  // Listen to Maps Quota events
  useEffect(() => {
    const handler = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  // Sync Supabase Auth session when configured
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    supabase.auth.getUser().then(({ data }) => {
      if (data?.user) {
        setUserProfile({
          id: data.user.id,
          email: data.user.email || '',
          fullName: (data.user.user_metadata?.full_name as string) || 'Commuter',
          isAuthenticated: true,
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

  const handleGlobalSignOut = () => {
    if (isSupabaseConfigured) {
      signOutSupabase();
    }
    setCommuterToken(null);
    setStaffAuth(null);
    setAdminAuth(null);
    setUserProfile({
      id: 'demo-commuter-01',
      email: 'commuter@punemetro.demo',
      fullName: 'Pune Commuter',
      isAuthenticated: false,
    });
    setActiveTab((prev) => (prev === 'STAFF' || prev === 'ADMIN' ? 'TRIP' : prev));
  };

  const handleUnifiedAuthenticated = (user: UnifiedAuthResult) => {
    if (user.role === 'admin' && user.token) {
      setAdminAuth({
        token: user.token,
        user: {
          id: user.id,
          username: user.username || 'admin',
          fullName: user.fullName,
        },
      });
      setActiveTab('ADMIN');
      return;
    }

    if (user.role === 'staff' && user.token) {
      setStaffAuth({
        token: user.token,
        user: {
          id: user.id,
          username: user.username || 'staff',
          fullName: user.fullName,
          stationName: user.stationName || 'Civil Court',
        },
      });
      setActiveTab('STAFF');
      return;
    }

    setCommuterToken(user.token || null);
    setUserProfile({
      id: user.id,
      email: user.email || '',
      fullName: user.fullName,
      isAuthenticated: true,
    });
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
      setTripState('PREVIEW');
      return;
    }

    if (payload.action_type === 'LOST_SEARCH') {
      setActiveTab('LOST_FOUND');
      setLostQuery(payload.query);
      setLostItems(payload.items ?? (payload.match ? [payload.match] : []));
      setSelectedLostItem(null);
      setSubmittedClaim(null);
      setLostState('BROWSE');
    }
  };

  const handleLostItemsLoaded = useCallback((query: string, items: FoundItemPublic[]) => {
    setLostQuery(query);
    setLostItems(items);
  }, []);

  const activeAccountLabel = adminAuth
    ? `${adminAuth.user.fullName} (Admin)`
    : staffAuth
      ? `${staffAuth.user.fullName} (Staff)`
      : userProfile.isAuthenticated
        ? userProfile.fullName
        : null;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Unified Sticky Top Stack */}
      <div className="sticky top-0 z-30">
        {/* Pune Metro Purple-to-Aqua Line Signature Rail + Top Navigation */}
        <div className="h-0.5 w-full bg-gradient-to-r from-violet-500 via-indigo-400 to-cyan-400" />
        <header className="bg-slate-950/95 backdrop-blur-md text-white border-b border-slate-800/80">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
            {/* Zone 1: Single-line Metro Saathi Wordmark */}
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveTab('TRIP');
                setTripState('IDLE');
              }}
              className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-white whitespace-nowrap shrink-0 group"
            >
              <svg
                width="26"
                height="26"
                viewBox="0 0 28 28"
                fill="none"
                aria-hidden="true"
                className="shrink-0 transition-transform duration-200 group-hover:scale-105"
              >
                <rect width="28" height="28" rx="8" fill="url(#ms_grad)" />
                <path
                  d="M7.5 19.5V9.5L14 15L20.5 9.5V19.5"
                  stroke="white"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="14" cy="20" r="1.7" fill="#67E8F9" />
                <defs>
                  <linearGradient id="ms_grad" x1="0" y1="0" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#7C3AED" />
                    <stop offset="1" stopColor="#0891B2" />
                  </linearGradient>
                </defs>
              </svg>
              <span>{t.brand}</span>
            </a>

            {/* Zone 2: Concise Single-Line Navigation */}
            <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
              <button
                type="button"
                onClick={() => setActiveTab('TRIP')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'TRIP'
                    ? 'border-violet-400 text-white'
                    : 'border-transparent text-slate-300 hover:text-white'
                }`}
              >
                {t.bookRoute}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('LOST_FOUND')}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'LOST_FOUND'
                    ? 'border-cyan-400 text-white'
                    : 'border-transparent text-slate-300 hover:text-white'
                }`}
              >
                {t.lostFound}
              </button>

              {staffAuth && (
                <button
                  type="button"
                  onClick={() => setActiveTab('STAFF')}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'STAFF'
                      ? 'border-cyan-400 text-white'
                      : 'border-transparent text-slate-300 hover:text-white'
                  }`}
                >
                  {t.staffPortal}
                </button>
              )}

              {adminAuth && (
                <button
                  type="button"
                  onClick={() => setActiveTab('ADMIN')}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === 'ADMIN'
                      ? 'border-violet-400 text-white'
                      : 'border-transparent text-slate-300 hover:text-white'
                  }`}
                >
                  {t.adminPortal}
                </button>
              )}
            </nav>

            {/* Zone 3: Language Switcher + Unified Sign In */}
            <div className="flex items-center gap-2 shrink-0">
              <div
                className="flex items-center bg-slate-800 border border-slate-700 rounded-lg p-0.5"
                role="group"
                aria-label="Language"
              >
                <Globe className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-1 hidden sm:block" />
                {LANG_OPTIONS.map((opt) => (
                  <button
                    key={opt.code}
                    type="button"
                    onClick={() => setLang(opt.code)}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
                      lang === opt.code
                        ? 'bg-violet-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {activeAccountLabel ? (
                <div className="flex items-center gap-2">
                  <span className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700/80 text-xs font-medium text-slate-200 whitespace-nowrap max-w-[180px] truncate">
                    <UserCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span className="truncate">{activeAccountLabel}</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleGlobalSignOut}
                    title={t.signOut}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-slate-200 whitespace-nowrap transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t.signOut}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white whitespace-nowrap shrink-0 transition-colors shadow-sm"
                >
                  <UserCheck className="w-3.5 h-3.5 text-violet-100" />
                  {t.signIn}
                </button>
              )}
            </div>
          </div>
        </header>
      </div>

      {/* Mobile Tab Switcher */}
      <div className="md:hidden bg-white border-b border-slate-200 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('TRIP')}
          className={`flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'TRIP' ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {t.bookRoute}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('LOST_FOUND')}
          className={`flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'LOST_FOUND' ? 'bg-cyan-600 text-white' : 'bg-slate-100 text-slate-700'
          }`}
        >
          {t.lostFound}
        </button>
        {staffAuth && (
          <button
            type="button"
            onClick={() => setActiveTab('STAFF')}
            className={`flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'STAFF' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {t.staffShort}
          </button>
        )}
        {adminAuth && (
          <button
            type="button"
            onClick={() => setActiveTab('ADMIN')}
            className={`flex-1 min-h-[38px] px-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'ADMIN' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {t.adminShort}
          </button>
        )}
      </div>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-32">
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
                lang={lang}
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
                  setTripState('PREVIEW');
                }}
                onEnterDisambiguate={(state) => {
                  setDisambiguation(state);
                  setPreviewRoute(null);
                  setTripState('DISAMBIGUATE');
                }}
                onPassengerCountChange={setPassengerCount}
                onResetToIdle={() => {
                  setPreviewRoute(null);
                  setPreviewOriginLandmark(null);
                  setPreviewLandmark(null);
                  setUsedDefaultFallback(false);
                  setWebSources([]);
                  setDisambiguation(null);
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
                lang={lang}
                fsmState={lostState}
                lastQuery={lostQuery}
                items={lostItems}
                selectedItem={selectedLostItem}
                submittedClaim={submittedClaim}
                onItemsLoaded={handleLostItemsLoaded}
                onSelectItemForClaim={(item) => {
                  setSelectedLostItem(item);
                  setLostState('CLAIM_FORM');
                }}
                onClaimSubmitted={(claim, updatedItem) => {
                  setSubmittedClaim(claim);
                  setSelectedLostItem(updatedItem);
                  setLostItems((prev) =>
                    prev.map((it) => (it.id === updatedItem.id ? updatedItem : it))
                  );
                  setLostState('CLAIM_PASS');
                }}
                onBackToList={() => {
                  setSubmittedClaim(null);
                  setSelectedLostItem(null);
                  setLostState('BROWSE');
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
              <StaffDashboard
                staffAuth={staffAuth}
                onStaffLogout={() => setStaffAuth(null)}
                onOpenSignIn={() => setAuthModalOpen(true)}
                onNavigateToAdmin={() => setActiveTab('ADMIN')}
              />
            </motion.div>
          )}

          {activeTab === 'ADMIN' && (
            <motion.div
              key="admin-portal"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              <AdminDashboard
                adminAuth={adminAuth}
                onAdminAuthenticated={(session) => setAdminAuth(session)}
                onAdminLogout={() => setAdminAuth(null)}
                onOpenSignIn={() => setAuthModalOpen(true)}
                onNavigateToStaffPortal={() => setActiveTab('STAFF')}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* One-Shot Floating Command Bar cleanly floating over Book & Route and Lost & Found */}
      {(activeTab === 'TRIP' || activeTab === 'LOST_FOUND') && (
        <CommandBar
          lang={lang}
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
        lang={lang}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleUnifiedAuthenticated}
      />
    </div>
  );
}
