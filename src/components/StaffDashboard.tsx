import React, { useEffect, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  KeyRound,
  Loader2,
  PackageCheck,
  ScanLine,
  Search,
  Upload,
} from 'lucide-react';
import { PUNE_METRO_STATIONS } from '../data/puneMetro';
import { uploadLostItemPhoto, type FoundItemStaff } from '../lib/supabase';

interface StaffDashboardProps {
  staffId: string;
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

export default function StaffDashboard({ staffId }: StaffDashboardProps) {
  const [stationName, setStationName] = useState('Civil Court');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [draft, setDraft] = useState<ExtractedDraft | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [inventory, setInventory] = useState<FoundItemStaff[]>([]);
  const [isLoadingInventory, setIsLoadingInventory] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNCLAIMED' | 'VERIFIED' | 'CLAIMED'>('ALL');
  const [searchFilter, setSearchFilter] = useState('');
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [claimErrorById, setClaimErrorById] = useState<Record<string, string>>({});

  const fetchInventory = async () => {
    setIsLoadingInventory(true);
    try {
      const res = await fetch('/api/staff/items', {
        headers: { 'x-metro-role': 'staff' },
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.items)) {
        setInventory(data.items);
      }
    } catch {
      // Keep current list on transient error
    } finally {
      setIsLoadingInventory(false);
    }
  };

  useEffect(() => {
    fetchInventory();
  }, []);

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

      const res = await fetch('/api/staff-ingest', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-metro-role': 'staff',
        },
        body: JSON.stringify({
          imageBase64,
          mimeType: file.type || 'image/jpeg',
          stationName,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not extract item attributes.');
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
      const res = await fetch('/api/staff/items', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-metro-role': 'staff',
        },
        body: JSON.stringify({
          staff_id: staffId,
          image_url: previewUrl,
          station_name: stationName,
          ...draft,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to save item.');
      setInventory((prev) => [data.item, ...prev]);
      setSaveSuccessMsg(
        `Logged ${draft.primary_color} ${draft.category} at ${stationName} (OTP: ${data.item.claim_otp}).`
      );
      setDraft(null);
      setPreviewUrl(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Save failed.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClaimWithOtp = async (itemId: string) => {
    const otp = (otpInputs[itemId] || '').trim();
    if (!otp) return;
    setClaimingId(itemId);
    setClaimErrorById((prev) => ({ ...prev, [itemId]: '' }));

    try {
      const res = await fetch('/api/staff/claim', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-metro-role': 'staff',
        },
        body: JSON.stringify({ itemId, otp }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Invalid OTP.');
      setInventory((prev) => prev.map((it) => (it.id === itemId ? data.item : it)));
      setOtpInputs((prev) => ({ ...prev, [itemId]: '' }));
    } catch (err: any) {
      setClaimErrorById((prev) => ({
        ...prev,
        [itemId]: err?.message || 'Invalid 4-digit OTP.',
      }));
    } finally {
      setClaimingId(null);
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
            {filteredInventory.map((item) => (
              <div
                key={item.id}
                className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
              >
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
                      Secret check: <span className="text-slate-800">{item.secret_verification_detail}</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-col items-start md:items-end gap-1.5 shrink-0">
                  {item.status === 'CLAIMED' ? (
                    <span className="text-xs font-medium text-emerald-700 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      Released to Owner
                    </span>
                  ) : (
                    <div className="flex items-center gap-2">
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
                          className="w-32 min-h-[40px] pl-8 pr-2.5 rounded-lg border border-slate-200 font-mono text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-violet-600"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={claimingId === item.id || (otpInputs[item.id] || '').length !== 4}
                        onClick={() => handleClaimWithOtp(item.id)}
                        className="min-h-[40px] px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                      >
                        {claimingId === item.id ? 'Checking…' : 'Mark Claimed'}
                      </button>
                    </div>
                  )}
                  {claimErrorById[item.id] && (
                    <span className="text-[11px] text-red-700">{claimErrorById[item.id]}</span>
                  )}
                  <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                    Desk OTP: {item.claim_otp}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
