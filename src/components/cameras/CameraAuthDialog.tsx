import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Shield, X } from 'lucide-react';
import { useCameraStore } from '../../store/cameraStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

export const CameraAuthDialog: React.FC = () => {
  const open = useCameraStore((s) => s.authDialogOpen);
  const setOpen = useCameraStore((s) => s.setAuthDialogOpen);
  const login = useCameraStore((s) => s.login);
  const authError = useCameraStore((s) => s.authError);
  const authLoading = useCameraStore((s) => s.authLoading);
  const mfaRequired = useCameraStore((s) => s.mfaRequired);
  const mfaMessage = useCameraStore((s) => s.mfaMessage);
  const resetMfaPrompt = useCameraStore((s) => s.resetMfaPrompt);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  if (!open || typeof document === 'undefined') return null;

  const handleClose = () => {
    setTotpCode('');
    setRecoveryCode('');
    setUseRecovery(false);
    setOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    if (mfaRequired) {
      if (useRecovery && !recoveryCode.trim()) return;
      if (!useRecovery && !totpCode.trim()) return;
    }
    const result = await login(
      username,
      password,
      mfaRequired && !useRecovery ? totpCode.trim() : undefined,
      mfaRequired && useRecovery ? recoveryCode.trim() : undefined
    );
    if (result === 'ok') {
      setPassword('');
      setTotpCode('');
      setRecoveryCode('');
      setUseRecovery(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-md"
    >
      <div
        className={`w-full max-w-sm rounded-3xl overflow-hidden shadow-2xl ${
          isDay ? 'ref-glass-day' : 'ref-glass-night'
        }`}
      >
        <div className="px-5 py-3.5 flex items-center justify-between border-b border-current/10">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#2563eb]" />
            <h3 className="text-sm font-bold">Sign In · Camera Control</h3>
          </div>
          <button
            onClick={handleClose}
            aria-label="Close sign-in dialog"
            className="w-7 h-7 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          <p className="text-[11px] leading-relaxed opacity-80">
            {mfaRequired
              ? mfaMessage || 'Enter the 6-digit code from your authenticator app or a recovery code.'
              : 'Camera management, security audit, and live CCTV endpoints require server-side authentication and RBAC.'}
          </p>

          {!mfaRequired ? (
            <>
              <div>
                <label htmlFor="atlas-auth-username" className="block text-[10.5px] font-semibold uppercase tracking-wider opacity-75 mb-1">
                  Username
                </label>
                <input
                  id="atlas-auth-username"
                  name="username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  placeholder="admin / operator / auditor"
                  required
                  className={`w-full h-9 px-3 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
                    isDay
                      ? 'bg-white/75 border-slate-900/15 text-slate-900'
                      : 'bg-slate-900/75 border-white/15 text-white'
                  }`}
                />
              </div>

              <div>
                <label htmlFor="atlas-auth-password" className="block text-[10.5px] font-semibold uppercase tracking-wider opacity-75 mb-1">
                  Password
                </label>
                <input
                  id="atlas-auth-password"
                  name="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="Enter password"
                  required
                  className={`w-full h-9 px-3 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
                    isDay
                      ? 'bg-white/75 border-slate-900/15 text-slate-900'
                      : 'bg-slate-900/75 border-white/15 text-white'
                  }`}
                />
              </div>
            </>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <label
                  htmlFor={useRecovery ? 'atlas-auth-recovery' : 'atlas-auth-totp'}
                  className="font-semibold uppercase tracking-wider opacity-75"
                >
                  {useRecovery ? 'One-Time Recovery Code' : '6-Digit Authenticator Code'}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setUseRecovery((v) => !v);
                    setTotpCode('');
                    setRecoveryCode('');
                  }}
                  className="text-[#2563eb] hover:underline font-medium"
                >
                  {useRecovery ? 'Use TOTP code' : 'Use recovery code'}
                </button>
              </div>
              {useRecovery ? (
                <input
                  id="atlas-auth-recovery"
                  name="recoveryCode"
                  type="text"
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value)}
                  placeholder="XXXX-XXXX"
                  autoFocus
                  required
                  className={`w-full h-9 px-3 rounded-xl text-xs font-mono border outline-none focus:ring-2 focus:ring-[#2563eb] ${
                    isDay
                      ? 'bg-white/75 border-slate-900/15 text-slate-900'
                      : 'bg-slate-900/75 border-white/15 text-white'
                  }`}
                />
              ) : (
                <input
                  id="atlas-auth-totp"
                  name="totpCode"
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\s+/g, ''))}
                  placeholder="123456"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  className={`w-full h-9 px-3 rounded-xl text-sm font-mono tracking-widest border outline-none focus:ring-2 focus:ring-[#2563eb] ${
                    isDay
                      ? 'bg-white/75 border-slate-900/15 text-slate-900'
                      : 'bg-slate-900/75 border-white/15 text-white'
                  }`}
                />
              )}
              <button
                type="button"
                onClick={() => {
                  resetMfaPrompt();
                  setTotpCode('');
                  setRecoveryCode('');
                  setUseRecovery(false);
                }}
                className="text-[10.5px] opacity-70 hover:opacity-100 underline"
              >
                ← Back to username / password
              </button>
            </div>
          )}

          {authError && (
            <div className="px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-700 dark:text-red-300 text-[11px]">
              {authError}
            </div>
          )}

          <div
            className={`px-3 py-2 rounded-xl text-[10px] leading-relaxed border ${
              isDay ? 'bg-white/45 border-slate-900/10' : 'bg-white/5 border-white/10'
            }`}
          >
            <Lock className="w-3 h-3 inline mr-1 opacity-75" />
            Passwords are never hardcoded in the UI. First-run local bootstrap credentials are generated in{' '}
            <code className="font-mono">backend/data/bootstrap_access.local</code> or set via backend env vars.
          </div>

          <button
            type="submit"
            disabled={authLoading}
            className="w-full h-9 rounded-full bg-[#2563eb] hover:bg-blue-700 disabled:opacity-60 text-white text-xs font-semibold transition"
          >
            {authLoading ? 'Authenticating…' : mfaRequired ? 'Verify & Sign In' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>,
    document.body
  );
};
