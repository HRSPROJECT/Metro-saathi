import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Building2,
  CheckCircle2,
  Loader2,
  MapPin,
  PackageSearch,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { FoundItemPublic, LostClaimRequest } from '../lib/supabase';
import { TRANSLATIONS, type AppLang } from '../lib/i18n';
import { safeFetchJson } from '../lib/http';

export type LostFoundState = 'BROWSE' | 'CLAIM_FORM' | 'CLAIM_PASS';

interface LostFoundFlowProps {
  lang: AppLang;
  fsmState: LostFoundState;
  lastQuery: string;
  items: FoundItemPublic[];
  selectedItem: FoundItemPublic | null;
  submittedClaim: LostClaimRequest | null;
  onItemsLoaded: (query: string, items: FoundItemPublic[]) => void;
  onSelectItemForClaim: (item: FoundItemPublic) => void;
  onClaimSubmitted: (claim: LostClaimRequest, updatedItem: FoundItemPublic) => void;
  onBackToList: () => void;
}

const QUICK_FILTERS = ['Backpack', 'Wallet', 'Earbuds', 'Bottle'];

export default function LostFoundFlow({
  lang,
  fsmState,
  lastQuery,
  items,
  selectedItem,
  submittedClaim,
  onItemsLoaded,
  onSelectItemForClaim,
  onClaimSubmitted,
  onBackToList,
}: LostFoundFlowProps) {
  const t = TRANSLATIONS[lang].lost;
  const [searchText, setSearchText] = useState(lastQuery);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [alertSaved, setAlertSaved] = useState(false);

  // Online Pre-Claim form states
  const [claimantName, setClaimantName] = useState('');
  const [claimantPhone, setClaimantPhone] = useState('');
  const [submittedDetail, setSubmittedDetail] = useState('');
  const [isSubmittingClaim, setIsSubmittingClaim] = useState(false);

  useEffect(() => {
    setSearchText(lastQuery);
  }, [lastQuery]);

  const fetchItems = useCallback(
    async (queryStr: string) => {
      setIsLoading(true);
      setErrorMsg(null);
      setAlertSaved(false);
      try {
        const { ok, data, error } = await safeFetchJson<{ items?: FoundItemPublic[] }>(
          '/api/lost-found/search',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query: queryStr.trim() }),
          }
        );
        if (!ok || !data) throw new Error(error || 'Unable to load found items.');
        onItemsLoaded(queryStr.trim(), Array.isArray(data.items) ? data.items : []);
      } catch (err: any) {
        setErrorMsg(err?.message || 'Unable to load found items.');
      } finally {
        setIsLoading(false);
      }
    },
    [onItemsLoaded]
  );

  const hasAutoLoadedRef = useRef(false);

  // Auto-load station inventory once on initial mount if empty and no query yet
  useEffect(() => {
    if (hasAutoLoadedRef.current) return;
    if (fsmState === 'BROWSE' && items.length === 0 && !lastQuery) {
      hasAutoLoadedRef.current = true;
      fetchItems('');
    }
  }, [fsmState, items.length, lastQuery, fetchItems]);

  const handleSaveAlert = async () => {
    try {
      const { ok, error } = await safeFetchJson('/api/lost-found/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: lastQuery || searchText || 'Unlisted lost item' }),
      });
      if (ok) {
        setAlertSaved(true);
      } else {
        setErrorMsg(error || 'Could not notify station desk right now.');
      }
    } catch {
      setErrorMsg('Could not notify station desk right now.');
    }
  };

  const handleClaimSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || isSubmittingClaim) return;
    setIsSubmittingClaim(true);
    setErrorMsg(null);

    try {
      const { ok, data, error } = await safeFetchJson<{
        claim?: LostClaimRequest;
        item?: FoundItemPublic;
      }>('/api/lost-found/claim-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemId: selectedItem.id,
          claimantName: claimantName.trim(),
          claimantPhone: claimantPhone.trim(),
          submittedDetail: submittedDetail.trim(),
        }),
      });
      if (!ok || !data?.claim || !data?.item) {
        throw new Error(error || 'Could not submit online claim.');
      }
      setClaimantName('');
      setClaimantPhone('');
      setSubmittedDetail('');
      onClaimSubmitted(data.claim, data.item);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to register online claim.');
    } finally {
      setIsSubmittingClaim(false);
    }
  };

  // STATE C — CLAIM REFERENCE PASS (Instructs Commuter to Visit Station for Physical Verification)
  if (fsmState === 'CLAIM_PASS' && selectedItem && submittedClaim) {
    return (
      <section className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-start gap-3 pb-5 border-b border-slate-200">
          <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900">{t.passTitle}</h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">{t.passSub}</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center">
            <span className="text-xs font-medium text-slate-500 block">{t.refCodeLabel}</span>
            <p className="text-3xl font-bold font-mono tracking-wider text-violet-700 mt-2 tabular-nums">
              {submittedClaim.reference_code}
            </p>
            <p className="text-xs text-slate-600 mt-2">
              {selectedItem.primary_color} {selectedItem.category}
            </p>
          </div>

          <div className="p-5 rounded-xl bg-cyan-50 border border-cyan-200 space-y-2">
            <span className="text-xs font-semibold text-cyan-800 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 shrink-0" />
              {t.visitStationTitle}
            </span>
            <p className="text-base font-bold text-slate-900">{selectedItem.station_name}</p>
            <p className="text-xs font-medium text-cyan-900">{selectedItem.counter_location}</p>
            <p className="text-xs text-slate-600 pt-1">{t.visitStationBody}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onBackToList();
            fetchItems('');
          }}
          className="w-full min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors"
        >
          {t.doneResetBtn}
        </button>
      </section>
    );
  }

  // STATE B — SIMPLE ONLINE PRE-CLAIM FORM
  if (fsmState === 'CLAIM_FORM' && selectedItem) {
    return (
      <section className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-5">
        <button
          type="button"
          onClick={onBackToList}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {t.cancelBtn}
        </button>

        <div className="pb-4 border-b border-slate-200">
          <h2 className="text-xl font-bold text-slate-900">{t.claimFormTitle}</h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-1">{t.claimFormSub}</p>
        </div>

        <div className="p-4 rounded-xl bg-cyan-50 border border-cyan-200 flex items-start gap-3">
          <Building2 className="w-5 h-5 text-cyan-700 shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-sm font-bold text-slate-900">
              {selectedItem.primary_color} {selectedItem.category}
            </p>
            <p className="text-xs text-slate-700">{selectedItem.public_summary}</p>
            <p className="text-xs font-semibold text-cyan-900 pt-1">
              {t.stationHeldAt}: {selectedItem.counter_location}
            </p>
          </div>
        </div>

        <form onSubmit={handleClaimSubmit} className="space-y-3.5">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">{t.yourName}</span>
            <input
              type="text"
              required
              value={claimantName}
              onChange={(e) => setClaimantName(e.target.value)}
              placeholder="e.g. Aarav Kulkarni"
              className="mt-1 w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">{t.phoneLabel}</span>
            <input
              type="tel"
              required
              value={claimantPhone}
              onChange={(e) => setClaimantPhone(e.target.value)}
              placeholder="e.g. 9822011223"
              className="mt-1 w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">{t.detailLabel}</span>
            <textarea
              required
              rows={2}
              value={submittedDetail}
              onChange={(e) => setSubmittedDetail(e.target.value)}
              placeholder={t.detailPlaceholder}
              className="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </label>

          {errorMsg && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmittingClaim}
            className="w-full min-h-[46px] rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {isSubmittingClaim && <Loader2 className="w-4 h-4 animate-spin" />}
            {t.submitClaimBtn}
          </button>
        </form>
      </section>
    );
  }

  // STATE A — EASY BROWSE & STATION LOCATION DIRECTORY
  return (
    <section className="max-w-4xl mx-auto space-y-5">
      <div className="bg-white rounded-2xl border border-slate-200/90 p-5 sm:p-7 shadow-sm space-y-5">
        <div>
          <p className="text-xs font-semibold text-cyan-700">{t.badge}</p>
          <h2 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 mt-1">
            {t.title}
          </h2>
          <p className="text-sm text-slate-600 mt-1">{t.subtitle}</p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchItems(searchText);
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full min-h-[46px] pl-10 pr-4 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="min-h-[46px] px-5 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            {t.searchBtn}
          </button>
          {lastQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchText('');
                fetchItems('');
              }}
              className="min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              {t.showAllBtn}
            </button>
          )}
        </form>

        <div className="flex flex-wrap items-center gap-2">
          {QUICK_FILTERS.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => {
                setSearchText(tag);
                fetchItems(tag);
              }}
              className="min-h-[34px] px-3 rounded-lg border border-slate-200 hover:border-violet-300 hover:bg-violet-50/60 text-xs font-medium text-slate-700 transition-colors"
            >
              {tag}
            </button>
          ))}
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-slate-600">
          <ShieldCheck className="w-4 h-4 text-cyan-700 shrink-0 mt-0.5" />
          <span>{t.privacyBanner}</span>
        </div>

        {errorMsg && <p className="text-xs text-red-700">{errorMsg}</p>}
      </div>

      {/* Station-Tagged Item Cards */}
      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-44 rounded-2xl bg-white border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-4">
          <PackageSearch className="w-8 h-8 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-700">{t.noItems}</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={handleSaveAlert}
              disabled={alertSaved}
              className="min-h-[42px] px-4 rounded-xl bg-violet-600 hover:bg-violet-700 disabled:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <BellRing className="w-4 h-4" />
              {alertSaved ? t.alertSavedBtn : t.reportAlertBtn}
            </button>
            {lastQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchText('');
                  fetchItems('');
                }}
                className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold"
              >
                {t.showAllBtn}
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => (
            <article
              key={item.id}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4 hover:border-cyan-300 transition-colors"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      {item.primary_color} {item.category}
                    </h3>
                    <p className="text-xs text-slate-600 mt-1">{item.public_summary}</p>
                  </div>
                </div>

                {/* Clear Station Where Item Is Held */}
                <div className="rounded-xl bg-cyan-50 border border-cyan-200 px-3.5 py-2.5 space-y-0.5">
                  <span className="text-[11px] font-medium text-cyan-800 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 shrink-0" />
                    {t.stationHeldAt}
                  </span>
                  <p className="text-sm font-bold text-slate-900">{item.station_name}</p>
                  <p className="text-xs text-slate-700">
                    {t.counterLabel}: {item.counter_location}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-500">
                  {item.pending_claims_count && item.pending_claims_count > 0
                    ? `${item.pending_claims_count} ${t.alreadyPending}`
                    : item.station_name}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectItemForClaim(item)}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  {t.claimItemBtn}
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
