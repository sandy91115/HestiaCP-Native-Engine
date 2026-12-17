import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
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
    <div className="flex min-h-screen items-center justify-center bg-[#0E0E10] px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="dm-card p-8">
          <div className="mb-7 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#2C2C32] bg-gradient-to-b from-[#2E2E34] to-[#17171A]">
              <span className="h-3.5 w-3.5 rounded-full bg-white shadow-[0_0_16px_4px_rgba(255,255,255,0.45)]" />
            </div>
            <div>
              <div className="font-display text-[19px] font-bold tracking-tight text-[#F4F4F5]">
                DeployManager
              </div>
              <div className="text-[12px] text-[#71717A]">HestiaCP Deployment Control Plane</div>
            </div>
          </div>

          <div className="mb-6">
            <h1 className="font-display text-[24px] font-bold tracking-tight text-[#F4F4F5]">
              {needsSetup ? 'Initialize Administrator' : 'Sign in to workspace'}
            </h1>
            <p className="mt-1 text-[14px] text-[#A1A1AA]">
              {needsSetup
                ? 'First-run setup: create your primary Super Admin account.'
                : 'Enter your credentials to manage servers and production deployments.'}
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-[#F87171]/30 bg-[#F87171]/10 px-3.5 py-2.5 text-[13px] text-[#F87171]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {needsSetup && (
              <div>
                <label
                  htmlFor="auth-name"
                  className="mb-1.5 block text-[13px] font-medium text-[#A1A1AA]"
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
                  className="dm-input w-full px-3.5 py-2.5"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-[13px] font-medium text-[#A1A1AA]"
              >
                Email Address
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
                className="dm-input w-full px-3.5 py-2.5"
              />
            </div>

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-[13px] font-medium text-[#A1A1AA]"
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
                className="dm-input w-full px-3.5 py-2.5"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="dm-btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-[14px]"
            >
              {needsSetup ? <ShieldCheck className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
              {loading ? 'Authenticating...' : needsSetup ? 'Initialize Workspace' : 'Sign in'}
            </button>
          </form>
        </div>

        <div className="text-center font-mono text-[11px] text-[#71717A]">
          Zero-Downtime Releases · AES-256-GCM Secrets · HestiaCP Native
        </div>
      </div>
    </div>
  );
};
