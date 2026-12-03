import React, { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  PackageCheck,
  ScanLine,
  Search,
  Upload,
} from 'lucide-react';
import { PUNE_METRO_STATIONS } from '../data/puneMetro';
import { uploadLostItemPhoto, type FoundItemStaff } from '../lib/supabase';
import { safeFetchJson } from '../lib/http';

export interface StaffAuthSession {
  token: string;
  user: {
    id: string;
    username: string;
    fullName: string;
    stationName: string;
  };
}

interface StaffDashboardProps {
  staffAuth: StaffAuthSession | null;
  onStaffLogout: () => void;
  onOpenSignIn: () => void;
  onNavigateToAdmin: () => void;
}

interface ExtractedDraft {
  category: string;
  primary_color: string;
  public_summary: string;
  secret_verification_detail: string;
  verification_question: string;
  search_tags: string[];
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

export default function StaffDashboard({
  staffAuth,
  onStaffLogout,
  onOpenSignIn,
  onNavigateToAdmin,
}: StaffDashboardProps) {
  // Staff Desk states
  const [stationName, setStationName] = useState(staffAuth?.user.stationName || 'Civil Court');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [draft, setDraft] = useState<ExtractedDraft | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [inventory, setInventory] = useState<FoundItemStaff[]>([]);
  const [isLoadingInventory, setIsLoadingInventory] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNCLAIMED' | 'VERIFIED' | 'CLAIMED'>('ALL');
  const [searchFilter, setSearchFilter] = useState('');
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [reviewingClaimId, setReviewingClaimId] = useState<string | null>(null);
  const [claimErrorById, setClaimErrorById] = useState<Record<string, string>>({});

  useEffect(() => {
    if (staffAuth?.user.stationName) {
      setStationName(staffAuth.user.stationName);
    }
  }, [staffAuth?.user.stationName]);

  const fetchInventory = useCallback(async () => {
    if (!staffAuth) return;
    setIsLoadingInventory(true);
    try {
      const { ok, status, data } = await safeFetchJson<{ items?: FoundItemStaff[] }>(
        '/api/staff/items',
        {
          headers: { Authorization: `Bearer ${staffAuth.token}` },
        }
      );
      if (status === 401 || status === 403) {
        onStaffLogout();
        return;
      }
      if (ok && Array.isArray(data?.items)) {
        setInventory(data.items);
      }
    } catch {
      // Keep current list on transient error
    } finally {
      setIsLoadingInventory(false);
    }
  }, [staffAuth, onStaffLogout]);

  useEffect(() => {
    if (staffAuth) {
      fetchInventory();
    } else {
      setInventory([]);
    }
  }, [staffAuth, fetchInventory]);

  if (!staffAuth) {
    return (
      <section className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-sm space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-600 text-white flex items-center justify-center shrink-0">
            <BadgeCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-cyan-700">Station Officer Portal</p>
            <h2 className="text-xl font-bold text-slate-900">Station Staff Desk</h2>
            <p className="text-xs text-slate-500 mt-1">
              Use your Staff username &amp; password inside the unified Sign In window to manage found items, online claims, and physical station releases.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenSignIn}
          className="w-full min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          Sign In with Staff Username
        </button>

        <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between gap-2">
          <span>Need a staff login created?</span>
          <button
            type="button"
            onClick={onNavigateToAdmin}
            className="font-semibold text-violet-700 hover:underline whitespace-nowrap"
          >
            Open Admin Portal
          </button>
        </div>
      </section>
    );
  }

  const handlePhotoSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrorMsg(null);
    setSaveSuccessMsg(null);
    setDraft(null);
    setIsAnalyzing(true);

    try {
      const [uploadedUrl, imageBase64] = await Promise.all([
        uploadLostItemPhoto(file),
        fileToBase64(file),
      ]);
      setPreviewUrl(uploadedUrl);

      const { ok, status, data, error } = await safeFetchJson<{ extracted?: ExtractedDraft }>(
        '/api/staff-ingest',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffAuth.token}`,
          },
          body: JSON.stringify({
            imageBase64,
            mimeType: file.type || 'image/jpeg',
            stationName,
          }),
        }
      );
      if (status === 401 || status === 403) {
        onStaffLogout();
        return;
      }
      if (!ok || !data?.extracted) throw new Error(error || 'Could not extract item attributes.');
      setDraft(data.extracted);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Photo analysis failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSaveToLog = async () => {
    if (!draft || !previewUrl || isSaving) return;
    setIsSaving(true);
    setErrorMsg(null);

    try {
      const { ok, status, data, error } = await safeFetchJson<{ item?: FoundItemStaff }>(
        '/api/staff/items',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffAuth.token}`,
          },
          body: JSON.stringify({
            image_url: previewUrl,
            station_name: stationName,
            ...draft,
          }),
        }
      );
      if (status === 401 || status === 403) {
        onStaffLogout();
        return;
      }
      if (!ok || !data?.item) throw new Error(error || 'Failed to save item.');
      setInventory((prev) => [data.item!, ...prev]);
      setSaveSuccessMsg(
        `Logged ${draft.primary_color} ${draft.category} at ${stationName}.`
      );
      setDraft(null);
      setPreviewUrl(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Save failed.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClaimWithOtp = async (itemId: string, directPhysicalCheck = false) => {
    const otp = (otpInputs[itemId] || '').trim();
    if (!directPhysicalCheck && !otp) return;
    setClaimingId(itemId);
    setClaimErrorById((prev) => ({ ...prev, [itemId]: '' }));

    try {
      const { ok, status, data, error } = await safeFetchJson<{ item?: FoundItemStaff | null }>(
        '/api/staff/claim',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffAuth.token}`,
          },
          body: JSON.stringify({ itemId, otp, directPhysicalCheck }),
        }
      );
      if (status === 401 || status === 403) {
        onStaffLogout();
        return;
      }
      if (!ok || !data) throw new Error(error || 'Could not release item.');
      setInventory((prev) => prev.map((it) => (it.id === itemId && data.item ? data.item : it)));
      setOtpInputs((prev) => ({ ...prev, [itemId]: '' }));
    } catch (err: any) {
      setClaimErrorById((prev) => ({
        ...prev,
        [itemId]: err?.message || 'Could not release item.',
      }));
    } finally {
      setClaimingId(null);
    }
  };

  const handleReviewClaim = async (claimId: string, itemId: string, decision: 'APPROVED' | 'REJECTED') => {
    setReviewingClaimId(claimId);
    setClaimErrorById((prev) => ({ ...prev, [itemId]: '' }));
    try {
      const { ok, status, data, error } = await safeFetchJson<{ item?: FoundItemStaff }>(
        '/api/staff/claim-review',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${staffAuth.token}`,
          },
          body: JSON.stringify({ claimId, decision }),
        }
      );
      if (status === 401 || status === 403) {
        onStaffLogout();
        return;
      }
      if (!ok || !data) throw new Error(error || 'Could not update claim status.');
      if (data.item) {
        setInventory((prev) => prev.map((it) => (it.id === itemId ? data.item! : it)));
      }
    } catch (err: any) {
      setClaimErrorById((prev) => ({
        ...prev,
        [itemId]: err?.message || 'Claim review failed.',
      }));
    } finally {
      setReviewingClaimId(null);
    }
  };

  const filteredInventory = inventory.filter((item) => {
    if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
    if (searchFilter.trim()) {
      const q = searchFilter.toLowerCase();
      return (
        item.category.toLowerCase().includes(q) ||
        item.primary_color.toLowerCase().includes(q) ||
        item.station_name.toLowerCase().includes(q) ||
        item.public_summary.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-8">
      {/* Logged-in Staff Officer Bar */}
      <section className="bg-white rounded-2xl border border-slate-200 px-5 py-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-600 text-white flex items-center justify-center shrink-0">
            <BadgeCheck className="w-4 h-4" />
          </div>
          <div>
            <p className="text-xs text-slate-500">
              Station Officer · <span className="font-mono">@{staffAuth.user.username}</span> ·{' '}
              {staffAuth.user.stationName}
            </p>
            <p className="text-sm font-bold text-slate-900">{staffAuth.user.fullName}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onStaffLogout}
          className="min-h-[38px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          <LogOut className="w-3.5 h-3.5" />
          Sign Out
        </button>
      </section>

      {/* 1-Snap Photo Logger */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <p className="text-xs text-slate-500">Station Officer Intake · Zero-Typing Flow</p>
            <h2 className="text-xl font-bold text-slate-900 mt-0.5">
              1-Snap Lost Item Logger
            </h2>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span>Station</span>
            <select
              value={stationName}
              onChange={(e) => setStationName(e.target.value)}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
            >
              {PUNE_METRO_STATIONS.map((s) => (
                <option key={s.id} value={s.name}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-5 items-start">
          <div className="lg:col-span-5">
            <label className="block cursor-pointer rounded-xl border-2 border-dashed border-slate-300 hover:border-violet-400 bg-slate-50 hover:bg-violet-50/40 transition-colors p-6 text-center">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handlePhotoSelected}
                className="hidden"
              />
              {previewUrl ? (
                <div className="space-y-3">
                  <img
                    src={previewUrl}
                    alt="Recovered item preview"
                    referrerPolicy="no-referrer"
                    className="w-full aspect-[4/3] object-cover rounded-lg border border-slate-200"
                  />
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-violet-700">
                    <Camera className="w-3.5 h-3.5" />
                    Snap or upload another photo
                  </span>
                </div>
              ) : (
                <div className="py-6 space-y-2">
                  <div className="w-11 h-11 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center mx-auto">
                    <Upload className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-slate-900">
                    Snap or Upload Found Item Photo
                  </p>
                  <p className="text-xs text-slate-500">
                    Automatically extracts category, color, summary, and hidden security detail.
                  </p>
                </div>
              )}
            </label>
          </div>

          <div className="lg:col-span-7 space-y-4">
            {isAnalyzing && (
              <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 flex items-center gap-3 text-sm text-slate-700">
                <Loader2 className="w-5 h-5 animate-spin text-violet-600" />
                <span>Analyzing photograph and generating anti-theft verification prompt…</span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
                {errorMsg}
              </div>
            )}

            {saveSuccessMsg && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-800 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{saveSuccessMsg}</span>
              </div>
            )}

            {draft && !isAnalyzing && (
              <div className="space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5 bg-slate-50/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-violet-700 flex items-center gap-1.5">
                    <ScanLine className="w-3.5 h-3.5" />
                    Extracted Catalog Record
                  </span>
                  <span className="text-xs text-slate-500">{stationName}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">Category</span>
                    <p className="font-semibold text-slate-900 mt-0.5">{draft.category}</p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">Primary Color</span>
                    <p className="font-semibold text-slate-900 mt-0.5">{draft.primary_color}</p>
                  </div>
                </div>

                <div>
                  <span className="text-xs text-slate-500 block">Public Summary (Safe for Search)</span>
                  <p className="text-sm text-slate-800 mt-0.5">{draft.public_summary}</p>
                </div>

                <div className="pt-3 border-t border-slate-200">
                  <span className="text-xs font-medium text-amber-800 block">
                    Hidden Security Detail (Withheld from Commuters)
                  </span>
                  <p className="text-sm font-medium text-slate-900 mt-0.5">
                    {draft.secret_verification_detail}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Prompt: “{draft.verification_question}”
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleSaveToLog}
                  disabled={isSaving}
                  className="w-full min-h-[46px] rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <PackageCheck className="w-4 h-4" />
                  )}
                  Save to Station Log
                </button>
              </div>
            )}

            {!draft && !isAnalyzing && !saveSuccessMsg && (
              <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-600">
                Upload any photo of a recovered bag, wallet, bottle, or gadget to auto-populate the station log in one click.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Active Station Inventory & OTP Claim Desk */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Active Station Inventory</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Enter a commuter’s 4-digit Claim OTP to release verified items.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Filter station or item…"
                className="min-h-[38px] pl-8 pr-3 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['ALL', 'UNCLAIMED', 'VERIFIED', 'CLAIMED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setStatusFilter(status)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === status
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {status === 'ALL' ? 'All' : status.charAt(0) + status.slice(1).toLowerCase()}
                </button>
              ))}
            </div>
          </div>
        </div>

        {isLoadingInventory ? (
          <div className="space-y-3 py-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-20 rounded-xl bg-slate-100 animate-pulse" />
            ))}
          </div>
        ) : filteredInventory.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
            No items match the selected filter.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {filteredInventory.map((item) => {
              const claims = item.claims || [];
              return (
                <div
                  key={item.id}
                  className="p-4 space-y-3 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0">
                      <img
                        src={item.image_url}
                        alt={`${item.primary_color} ${item.category}`}
                        referrerPolicy="no-referrer"
                        className="w-20 h-16 rounded-lg object-cover border border-slate-200 shrink-0 bg-slate-100"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900 text-sm">
                            {item.primary_color} {item.category}
                          </span>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-600 font-medium">{item.station_name}</span>
                          <span className="text-slate-400" aria-hidden="true">
                            ·
                          </span>
                          <span
                            className={`font-semibold ${
                              item.status === 'CLAIMED'
                                ? 'text-slate-500'
                                : item.status === 'VERIFIED'
                                  ? 'text-emerald-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600">{item.public_summary}</p>
                        <p className="text-xs text-slate-500">
                          Secret check:{' '}
                          <span className="text-slate-800">{item.secret_verification_detail}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-start md:items-end gap-2 shrink-0">
                      {item.status === 'CLAIMED' ? (
                        <span className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4" />
                          Verified &amp; Released at Station
                        </span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="relative">
                            <KeyRound className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              maxLength={4}
                              value={otpInputs[item.id] || ''}
                              onChange={(e) =>
                                setOtpInputs((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.value.replace(/\D/g, ''),
                                }))
                              }
                              placeholder="4-digit OTP"
                              className="w-28 min-h-[38px] pl-8 pr-2 rounded-lg border border-slate-200 font-mono text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-600"
                            />
                          </div>
                          <button
                            type="button"
                            disabled={claimingId === item.id || (otpInputs[item.id] || '').length !== 4}
                            onClick={() => handleClaimWithOtp(item.id, false)}
                            className="min-h-[38px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                          >
                            {claimingId === item.id ? 'Checking…' : 'OTP Release'}
                          </button>
                          <button
                            type="button"
                            disabled={claimingId === item.id}
                            onClick={() => handleClaimWithOtp(item.id, true)}
                            className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                          >
                            Physical ID Verified
                          </button>
                        </div>
                      )}
                      {claimErrorById[item.id] && (
                        <span className="text-[11px] text-red-700">{claimErrorById[item.id]}</span>
                      )}
                      <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                        Station Ref OTP: {item.claim_otp}
                      </span>
                    </div>
                  </div>

                  {/* Incoming Online Claims Queue for Physical Verification */}
                  {claims.length > 0 && (
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        Online Claim Requests ({claims.length})
                      </p>
                      <div className="space-y-2">
                        {claims.map((claim) => (
                          <div
                            key={claim.id}
                            className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-bold text-violet-700">
                                  {claim.reference_code}
                                </span>
                                <span className="font-semibold text-slate-900">
                                  {claim.claimant_name}
                                </span>
                                <span className="text-slate-500 font-mono">
                                  {claim.claimant_phone}
                                </span>
                                <span
                                  className={`text-[11px] font-semibold ${
                                    claim.status === 'APPROVED'
                                      ? 'text-emerald-700'
                                      : claim.status === 'REJECTED'
                                        ? 'text-red-700'
                                        : 'text-amber-700'
                                  }`}
                                >
                                  {claim.status}
                                </span>
                              </div>
                              <p className="text-xs text-slate-700">
                                Submitted detail:{' '}
                                <span className="font-medium text-slate-900">
                                  “{claim.submitted_detail}”
                                </span>
                              </p>
                            </div>

                            {claim.status === 'PENDING_STAFF' && item.status !== 'CLAIMED' && (
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={reviewingClaimId === claim.id}
                                  onClick={() => handleReviewClaim(claim.id, item.id, 'APPROVED')}
                                  className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                                >
                                  Verify &amp; Release Item
                                </button>
                                <button
                                  type="button"
                                  disabled={reviewingClaimId === claim.id}
                                  onClick={() => handleReviewClaim(claim.id, item.id, 'REJECTED')}
                                  className="min-h-[34px] px-3 rounded-lg border border-red-200 bg-white hover:bg-red-50 disabled:opacity-50 text-red-700 text-xs font-semibold whitespace-nowrap transition-colors"
                                >
                                  Reject
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
