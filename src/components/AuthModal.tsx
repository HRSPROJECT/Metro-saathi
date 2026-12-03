import React, { useState } from 'react';
import { Loader2, LogIn, X } from 'lucide-react';
import {
  isSupabaseConfigured,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '../lib/supabase';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthenticated: (user: { id: string; email: string; fullName: string }) => void;
}

export default function AuthModal({ isOpen, onClose, onAuthenticated }: AuthModalProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsLoading(true);
    try {
      if (!isSupabaseConfigured) {
        onAuthenticated({
          id: `demo-${email.replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'user'}`,
          email: email || 'commuter@punemetro.demo',
          fullName: fullName || email.split('@')[0] || 'Pune Commuter',
        });
        onClose();
        return;
      }

      if (mode === 'signin') {
        const data = await signInWithEmail(email, password);
        if (data.user) {
          onAuthenticated({
            id: data.user.id,
            email: data.user.email || email,
            fullName:
              (data.user.user_metadata?.full_name as string) ||
              email.split('@')[0] ||
              'Commuter',
          });
          onClose();
        }
      } else {
        const data = await signUpWithEmail(email, password, fullName);
        if (data.user) {
          onAuthenticated({
            id: data.user.id,
            email: data.user.email || email,
            fullName: fullName || 'Commuter',
          });
          onClose();
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Authentication failed.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogle = async () => {
    setErrorMsg(null);
    if (!isSupabaseConfigured) {
      onAuthenticated({
        id: 'demo-google-commuter',
        email: 'commuter@punemetro.demo',
        fullName: 'Aarav Kulkarni',
      });
      onClose();
      return;
    }
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Google sign-in unavailable.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 shadow-xl space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {mode === 'signin' ? 'Sign In to MetroFlow Pune' : 'Create Commuter Account'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isSupabaseConfigured
                ? 'Connected to Supabase Auth'
                : 'Demo profile mode active (use Role Switcher in header anytime)'}
            </p>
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

        <button
          type="button"
          onClick={handleGoogle}
          className="w-full min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-800 flex items-center justify-center gap-2 transition-colors"
        >
          <LogIn className="w-4 h-4 text-violet-600" />
          Continue with Google
        </button>

        <div className="relative flex items-center justify-center text-xs text-slate-400">
          <span className="bg-white px-3 z-10">or email</span>
          <div className="absolute inset-x-0 h-px bg-slate-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === 'signup' && (
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Full name"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
            />
          )}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
          />

          {errorMsg && <p className="text-xs text-red-700">{errorMsg}</p>}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'signin' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <p className="text-xs text-center text-slate-600">
          {mode === 'signin' ? 'New commuter?' : 'Already registered?'}{' '}
          <button
            type="button"
            onClick={() => setMode(mode === 'signin' ? 'signup' : 'signin')}
            className="font-semibold text-violet-700 hover:underline"
          >
            {mode === 'signin' ? 'Create account' : 'Sign in'}
          </button>
        </p>
      </div>
    </div>
  );
}
