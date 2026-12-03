import React, { useState } from 'react';
import { Loader2, Shield, UserCheck, X } from 'lucide-react';
import {
  isSupabaseConfigured,
  signInWithEmail,
  signUpWithEmail,
  type UserRole,
} from '../lib/supabase';
import { TRANSLATIONS, type AppLang } from '../lib/i18n';
import { safeFetchJson } from '../lib/http';

export interface UnifiedAuthResult {
  id: string;
  role: UserRole;
  fullName: string;
  email?: string;
  username?: string;
  stationName?: string;
  token?: string;
}

interface AuthModalProps {
  isOpen: boolean;
  lang: AppLang;
  onClose: () => void;
  onAuthenticated: (user: UnifiedAuthResult) => void;
}

export default function AuthModal({ isOpen, lang, onClose, onAuthenticated }: AuthModalProps) {
  const t = TRANSLATIONS[lang].auth;
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoading(true);
    const trimmedId = identifier.trim();

    try {
      if (mode === 'signin') {
        // Unified server login checks Admin -> Staff -> Local Commuter seamlessly
        const { ok, status, data, error } = await safeFetchJson<{
          token?: string;
          user?: {
            id: string;
            role: UserRole;
            fullName: string;
            email?: string;
            username?: string;
            stationName?: string;
          };
        }>('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: trimmedId,
            password,
          }),
        });

        if (ok && data?.user) {
          setPassword('');
          onAuthenticated({
            id: data.user.id,
            role: data.user.role,
            fullName: data.user.fullName,
            email: data.user.email,
            username: data.user.username,
            stationName: data.user.stationName,
            token: data.token,
          });
          onClose();
          return;
        }

        // If identifier is an email and Supabase is configured, try Supabase Auth too
        if (status === 401 && trimmedId.includes('@') && isSupabaseConfigured) {
          const supaData = await signInWithEmail(trimmedId, password);
          if (supaData.user) {
            setPassword('');
            onAuthenticated({
              id: supaData.user.id,
              role: 'commuter',
              email: supaData.user.email || trimmedId,
              fullName:
                (supaData.user.user_metadata?.full_name as string) ||
                trimmedId.split('@')[0] ||
                'Commuter',
            });
            onClose();
            return;
          }
        }

        throw new Error(error || 'Invalid email/username or password.');
      }

      // Commuter account creation
      if (!isSupabaseConfigured) {
        const { ok, data, error } = await safeFetchJson<{
          token?: string;
          user?: { id: string; email?: string; fullName: string };
        }>('/api/auth/commuter/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: trimmedId,
            password,
            fullName: fullName.trim(),
          }),
        });
        if (!ok || !data?.user) {
          throw new Error(error || 'Could not create commuter account.');
        }
        setPassword('');
        onAuthenticated({
          id: data.user.id,
          role: 'commuter',
          email: data.user.email,
          fullName: data.user.fullName,
          token: data.token,
        });
        onClose();
        return;
      }

      const supaSignUp = await signUpWithEmail(trimmedId, password, fullName.trim());
      if (supaSignUp.user) {
        setPassword('');
        onAuthenticated({
          id: supaSignUp.user.id,
          role: 'commuter',
          email: supaSignUp.user.email || trimmedId,
          fullName: fullName.trim() || 'Commuter',
        });
        onClose();
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Authentication failed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <svg
              width="34"
              height="34"
              viewBox="0 0 28 28"
              fill="none"
              aria-hidden="true"
              className="shrink-0 mt-0.5"
            >
              <rect width="28" height="28" rx="8" fill="url(#ms_auth_grad)" />
              <path
                d="M7.5 19.5V9.5L14 15L20.5 9.5V19.5"
                stroke="white"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="14" cy="20" r="1.7" fill="#67E8F9" />
              <defs>
                <linearGradient id="ms_auth_grad" x1="0" y1="0" x2="28" y2="28" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#7C3AED" />
                  <stop offset="1" stopColor="#0891B2" />
                </linearGradient>
              </defs>
            </svg>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                {mode === 'signin' ? t.signInTitle : t.createTitle}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-violet-600 shrink-0" />
                <span>{mode === 'signin' ? t.signInSub : t.createSub}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t.fullNamePlaceholder}
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          )}

          <input
            type={mode === 'signup' ? 'email' : 'text'}
            required
            autoComplete="username"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder={
              mode === 'signin' ? t.identifierPlaceholder : 'Email address'
            }
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
          />

          <input
            type="password"
            required
            minLength={mode === 'signup' ? 6 : 1}
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'signup' ? t.newPasswordPlaceholder : t.passwordPlaceholder}
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
          />

          {errorMsg && (
            <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'signin' ? t.signInBtn : t.createBtn}
          </button>
        </form>

        {mode === 'signin' && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-slate-600">
            <Shield className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
            <span>{t.roleHint}</span>
          </div>
        )}

        <p className="text-xs text-center text-slate-600">
          {mode === 'signin' ? t.newCommuterPrompt : t.alreadyPrompt}{' '}
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setMode(mode === 'signin' ? 'signup' : 'signin');
            }}
            className="font-semibold text-violet-700 hover:underline"
          >
            {mode === 'signin' ? t.createLink : t.signInLink}
          </button>
        </p>
      </div>
    </div>
  );
}
