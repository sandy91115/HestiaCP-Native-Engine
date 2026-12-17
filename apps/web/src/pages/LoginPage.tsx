import React, { useState } from 'react';
import { Lock, Rocket, ShieldCheck } from 'lucide-react';
import { apiFetch, setCsrfToken, type SessionUser } from '../lib/api';

interface LoginPageProps {
  needsSetup: boolean;
  onAuthenticated: (user: SessionUser) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ needsSetup, onAuthenticated }) => {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = needsSetup ? '/auth/setup' : '/auth/login';
      const body = needsSetup ? { name, email, password } : { email, password };
      const res = await apiFetch<{ user: SessionUser; csrfToken: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setCsrfToken(res.csrfToken);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0c1222] p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 ring-1 ring-sky-400/30">
            <Rocket className="h-5 w-5 text-sky-400" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-white">DeployManager</h1>
            <p className="text-xs text-slate-400">HestiaCP Production Deployment Platform</p>
          </div>
        </div>

        <div className="mb-6">
          <h2 className="text-xl font-semibold text-white">
            {needsSetup ? 'Create Super Admin Account' : 'Welcome back'}
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {needsSetup
              ? 'First-run setup: initialize your administrator workspace.'
              : 'Sign in to manage servers, domains, and zero-downtime deployments.'}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsSetup && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Full Name
              </label>
              <input
                id="auth-name"
                name="name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Agency Admin"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium text-slate-300">
              Email
            </label>
            <input
              id="auth-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@yourdomain.com"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              Password {needsSetup ? '(min 10 characters)' : ''}
            </label>
            <input
              id="auth-password"
              name="password"
              type="password"
              required
              minLength={needsSetup ? 10 : 1}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            {needsSetup ? <ShieldCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
            {loading ? 'Authenticating...' : needsSetup ? 'Initialize Workspace' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
};
