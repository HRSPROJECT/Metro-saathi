import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  LogOut,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
} from 'lucide-react';
import { PUNE_METRO_STATIONS } from '../data/puneMetro';
import { safeFetchJson } from '../lib/http';

export interface AdminAuthSession {
  token: string;
  user: {
    id: string;
    username: string;
    fullName: string;
  };
}

interface StaffAccountRow {
  id: string;
  username: string;
  fullName: string;
  stationName: string;
  active: boolean;
  createdAt: string;
}

interface AdminDashboardProps {
  adminAuth: AdminAuthSession | null;
  onAdminAuthenticated: (session: AdminAuthSession) => void;
  onAdminLogout: () => void;
  onOpenSignIn: () => void;
  onNavigateToStaffPortal: () => void;
}

export default function AdminDashboard({
  adminAuth,
  onAdminAuthenticated,
  onAdminLogout,
  onOpenSignIn,
  onNavigateToStaffPortal,
}: AdminDashboardProps) {
  const [statusLoading, setStatusLoading] = useState(true);
  const [adminClaimed, setAdminClaimed] = useState(true);
  const [usingEnvAdminPasscode, setUsingEnvAdminPasscode] = useState(false);

  // First-run setup form states
  const [username, setUsername] = useState('admin');
  const [fullName, setFullName] = useState('Pune Metro Chief Admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Staff provisioning states
  const [staffList, setStaffList] = useState<StaffAccountRow[]>([]);
  const [staffLoading, setStaffLoading] = useState(false);
  const [newStaffFullName, setNewStaffFullName] = useState('');
  const [newStaffUsername, setNewStaffUsername] = useState('');
  const [newStaffStation, setNewStaffStation] = useState('Civil Court');
  const [newStaffPassword, setNewStaffPassword] = useState('');
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Inline password reset & delete confirmation states
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyStaffId, setBusyStaffId] = useState<string | null>(null);

  const fetchAuthStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const { ok, data } = await safeFetchJson<{
        adminClaimed?: boolean;
        usingEnvAdminPasscode?: boolean;
        adminUsernameHint?: string;
      }>('/api/auth/status');
      if (ok && data) {
        setAdminClaimed(Boolean(data.adminClaimed));
        setUsingEnvAdminPasscode(Boolean(data.usingEnvAdminPasscode));
        if (data.adminUsernameHint) {
          setUsername(data.adminUsernameHint);
        }
      }
    } catch {
      // Keep default state on transient failure
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const fetchStaffDirectory = useCallback(async () => {
    if (!adminAuth) return;
    setStaffLoading(true);
    try {
      const { ok, status, data } = await safeFetchJson<{ staff?: StaffAccountRow[] }>(
        '/api/admin/staff',
        {
          headers: { Authorization: `Bearer ${adminAuth.token}` },
        }
      );
      if (status === 401 || status === 403) {
        onAdminLogout();
        return;
      }
      if (ok && Array.isArray(data?.staff)) {
        setStaffList(data.staff);
      }
    } catch {
      // Retain list on transient error
    } finally {
      setStaffLoading(false);
    }
  }, [adminAuth, onAdminLogout]);

  useEffect(() => {
    fetchAuthStatus();
  }, [fetchAuthStatus]);

  useEffect(() => {
    if (adminAuth) {
      fetchStaffDirectory();
    } else {
      setStaffList([]);
    }
  }, [adminAuth, fetchStaffDirectory]);

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    if (password.length < 8) {
      setAuthError('Admin password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const { ok, data, error } = await safeFetchJson<{
        token?: string;
        user?: AdminAuthSession['user'];
      }>('/api/auth/admin/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
          fullName: fullName.trim(),
        }),
      });
      if (!ok || !data?.token || !data?.user) {
        throw new Error(error || 'Could not initialize admin account.');
      }
      setPassword('');
      setConfirmPassword('');
      setAdminClaimed(true);
      onAdminAuthenticated({ token: data.token, user: data.user });
    } catch (err: any) {
      setAuthError(err?.message || 'Setup failed.');
      fetchAuthStatus();
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminAuth) return;
    setActionError(null);
    setActionMsg(null);
    setCreateSubmitting(true);

    try {
      const { ok, status, data, error } = await safeFetchJson<{ staff?: StaffAccountRow }>(
        '/api/admin/staff',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminAuth.token}`,
          },
          body: JSON.stringify({
            fullName: newStaffFullName.trim(),
            username: newStaffUsername.trim(),
            stationName: newStaffStation,
            password: newStaffPassword,
          }),
        }
      );
      if (status === 401 || status === 403) {
        onAdminLogout();
        return;
      }
      if (!ok || !data?.staff) throw new Error(error || 'Could not create staff login.');

      setStaffList((prev) => [data.staff!, ...prev]);
      setActionMsg(
        `Created staff account @${data.staff.username} assigned to ${data.staff.stationName}. They can now log in via Sign In.`
      );
      setNewStaffFullName('');
      setNewStaffUsername('');
      setNewStaffPassword('');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to create staff login.');
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleToggleActive = async (staff: StaffAccountRow) => {
    if (!adminAuth) return;
    setBusyStaffId(staff.id);
    setActionError(null);
    try {
      const { ok, status, data, error } = await safeFetchJson<{ staff?: StaffAccountRow }>(
        `/api/admin/staff/${encodeURIComponent(staff.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminAuth.token}`,
          },
          body: JSON.stringify({ active: !staff.active }),
        }
      );
      if (status === 401 || status === 403) {
        onAdminLogout();
        return;
      }
      if (!ok || !data?.staff) throw new Error(error || 'Could not update staff status.');
      setStaffList((prev) => prev.map((s) => (s.id === staff.id ? data.staff! : s)));
    } catch (err: any) {
      setActionError(err?.message || 'Update failed.');
    } finally {
      setBusyStaffId(null);
    }
  };

  const handleResetPassword = async (staffId: string) => {
    if (!adminAuth || resetPasswordVal.length < 6) {
      setActionError('New staff password must be at least 6 characters.');
      return;
    }
    setBusyStaffId(staffId);
    setActionError(null);
    try {
      const { ok, status, data, error } = await safeFetchJson<{ staff?: StaffAccountRow }>(
        `/api/admin/staff/${encodeURIComponent(staffId)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminAuth.token}`,
          },
          body: JSON.stringify({ password: resetPasswordVal }),
        }
      );
      if (status === 401 || status === 403) {
        onAdminLogout();
        return;
      }
      if (!ok || !data?.staff) throw new Error(error || 'Could not update password.');
      setActionMsg(`Password updated for @${data.staff.username}.`);
      setResetTargetId(null);
      setResetPasswordVal('');
    } catch (err: any) {
      setActionError(err?.message || 'Password reset failed.');
    } finally {
      setBusyStaffId(null);
    }
  };

  const handleDeleteStaff = async (staff: StaffAccountRow) => {
    if (!adminAuth) return;
    setBusyStaffId(staff.id);
    setActionError(null);
    try {
      const { ok, status, error } = await safeFetchJson(
        `/api/admin/staff/${encodeURIComponent(staff.id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminAuth.token}` },
        }
      );
      if (status === 401 || status === 403) {
        onAdminLogout();
        return;
      }
      if (!ok) {
        throw new Error(error || 'Could not delete staff user.');
      }
      setStaffList((prev) => prev.filter((s) => s.id !== staff.id));
      setConfirmDeleteId(null);
      setActionMsg(`Removed staff account @${staff.username}.`);
    } catch (err: any) {
      setActionError(err?.message || 'Delete failed.');
    } finally {
      setBusyStaffId(null);
    }
  };

  // Unauthenticated View: Single-Admin First-Run Setup or Unified Sign-In Prompt
  if (!adminAuth) {
    if (statusLoading) {
      return (
        <div className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-8 shadow-sm flex items-center justify-center gap-3 text-sm text-slate-600">
          <Loader2 className="w-4 h-4 animate-spin text-violet-600" />
          <span>Checking system administrator status…</span>
        </div>
      );
    }

    const showFirstRunSetup = !adminClaimed && !usingEnvAdminPasscode;

    if (!showFirstRunSetup) {
      return (
        <section className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-violet-700">Single-Admin Access Control</p>
              <h2 className="text-xl font-bold text-slate-900">Admin Portal</h2>
              <p className="text-xs text-slate-500 mt-1">
                Sign in with your administrator username and password inside the unified Sign In window to manage station staff accounts.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenSignIn}
            className="w-full min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            Sign In as Admin
          </button>
        </section>
      );
    }

    return (
      <section className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 sm:p-7 shadow-sm space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-medium text-violet-700">Single-Admin Access Control</p>
            <h2 className="text-xl font-bold text-slate-900">Initialize System Admin</h2>
            <p className="text-xs text-slate-500 mt-1">
              Configure the single administrator account for Metro Saathi. Registration locks permanently once claimed.
            </p>
          </div>
        </div>

        <form onSubmit={handleClaimAdmin} className="space-y-3.5">
          <label className="block">
            <span className="text-xs font-medium text-slate-700">Admin Full Name</span>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Metro Operations Admin"
              className="mt-1 w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Admin Username</span>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="admin"
              className="mt-1 w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">
              Create Admin Password (min 8 chars)
            </span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </label>

          <label className="block">
            <span className="text-xs font-medium text-slate-700">Confirm Password</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          </label>

          {authError && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={authSubmitting}
            className="w-full min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {authSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Claim Single Admin Account
          </button>
        </form>
      </section>
    );
  }

  // Authenticated Single-Admin Portal
  return (
    <div className="space-y-6">
      <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">
              Single System Administrator · <span className="font-mono">@{adminAuth.user.username}</span>
            </p>
            <h2 className="text-xl font-bold text-slate-900">{adminAuth.user.fullName}</h2>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onNavigateToStaffPortal}
            className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 whitespace-nowrap transition-colors"
          >
            Open Staff Portal
          </button>
          <button
            type="button"
            onClick={onAdminLogout}
            className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Create Staff Account Card */}
        <section className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-violet-600" />
            <h3 className="text-base font-bold text-slate-900">Create Station Staff Login</h3>
          </div>
          <p className="text-xs text-slate-500">
            Provision individual credentials for Pune Metro station officers to access the Lost &amp; Found Staff Desk.
          </p>

          <form onSubmit={handleCreateStaff} className="space-y-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-700">Officer Full Name</span>
              <input
                type="text"
                required
                value={newStaffFullName}
                onChange={(e) => setNewStaffFullName(e.target.value)}
                placeholder="e.g. Rohan Deshmukh"
                className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Staff Username</span>
              <input
                type="text"
                required
                pattern="[a-zA-Z0-9._-]{3,32}"
                value={newStaffUsername}
                onChange={(e) => setNewStaffUsername(e.target.value)}
                placeholder="e.g. rohan.civilcourt"
                className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Assigned Station</span>
              <select
                value={newStaffStation}
                onChange={(e) => setNewStaffStation(e.target.value)}
                className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-violet-600"
              >
                {PUNE_METRO_STATIONS.map((s) => (
                  <option key={s.id} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-700">Initial Password (min 6 chars)</span>
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={newStaffPassword}
                onChange={(e) => setNewStaffPassword(e.target.value)}
                placeholder="••••••••"
                className="mt-1 w-full min-h-[42px] px-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            </label>

            {actionError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                {actionError}
              </p>
            )}

            {actionMsg && (
              <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{actionMsg}</span>
              </p>
            )}

            <button
              type="submit"
              disabled={createSubmitting}
              className="w-full min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              {createSubmitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              Create Staff Account
            </button>
          </form>
        </section>

        {/* Staff Directory */}
        <section className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">Provisioned Staff Logins</h3>
              <p className="text-xs text-slate-500">
                {staffList.length} station officer account{staffList.length === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          {staffLoading ? (
            <div className="space-y-2.5">
              {[1, 2].map((i) => (
                <div key={i} className="h-16 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : staffList.length === 0 ? (
            <div className="py-10 px-4 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No station staff accounts created yet. Use the form on the left to create your first staff login.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
              {staffList.map((staff) => (
                <div key={staff.id} className="p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">{staff.fullName}</span>
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            staff.active
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {staff.active ? 'Active' : 'Disabled'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        <span className="font-mono text-slate-700">@{staff.username}</span> ·{' '}
                        {staff.stationName}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busyStaffId === staff.id}
                        onClick={() => {
                          setResetTargetId(resetTargetId === staff.id ? null : staff.id);
                          setResetPasswordVal('');
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        Reset Password
                      </button>
                      <button
                        type="button"
                        disabled={busyStaffId === staff.id}
                        onClick={() => handleToggleActive(staff)}
                        className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1"
                      >
                        {staff.active ? (
                          <>
                            <UserX className="w-3.5 h-3.5 text-amber-600" />
                            Disable
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                            Enable
                          </>
                        )}
                      </button>

                      {confirmDeleteId === staff.id ? (
                        <button
                          type="button"
                          disabled={busyStaffId === staff.id}
                          onClick={() => handleDeleteStaff(staff)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyStaffId === staff.id}
                          onClick={() => setConfirmDeleteId(staff.id)}
                          aria-label={`Delete ${staff.username}`}
                          className="min-h-[34px] px-2.5 rounded-lg border border-red-200 hover:bg-red-50 text-xs font-medium text-red-700 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {resetTargetId === staff.id && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                      <input
                        type="password"
                        minLength={6}
                        value={resetPasswordVal}
                        onChange={(e) => setResetPasswordVal(e.target.value)}
                        placeholder="New password (min 6 chars)"
                        className="flex-1 min-w-[180px] min-h-[36px] px-3 rounded-lg border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-violet-600"
                      />
                      <button
                        type="button"
                        disabled={busyStaffId === staff.id || resetPasswordVal.length < 6}
                        onClick={() => handleResetPassword(staff.id)}
                        className="min-h-[36px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold"
                      >
                        Save Password
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
