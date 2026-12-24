import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  FileText,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  Save,
  Settings2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import {
  AssessmentFinding,
  AuditChainEntry,
  SecurityConfig,
  SecurityOverview,
  SecurityUserRow,
  SessionRow,
  securityApi,
} from '../../services/securityApi';
import { useCameraStore } from '../../store/cameraStore';
import { SecurityTab, useSecurityStore } from '../../store/securityStore';
import { useEnvironmentStore } from '../../store/environmentStore';
import { computeDayNightState } from '../../environment/dayNight/dayNightCycle';

const SEV_BADGE: Record<string, string> = {
  INFO: 'bg-slate-500/20 text-slate-700 dark:text-slate-300 border-slate-500/35',
  LOW: 'bg-blue-500/20 text-blue-700 dark:text-blue-300 border-blue-500/40',
  MEDIUM: 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
  HIGH: 'bg-orange-500/20 text-orange-800 dark:text-orange-300 border-orange-500/40',
  CRITICAL: 'bg-red-500/20 text-red-700 dark:text-red-300 border-red-500/40',
};

export const SecurityPanel: React.FC = () => {
  const panelOpen = useSecurityStore((s) => s.panelOpen);
  const setPanelOpen = useSecurityStore((s) => s.setPanelOpen);
  const activeTab = useSecurityStore((s) => s.activeTab);
  const setActiveTab = useSecurityStore((s) => s.setActiveTab);

  const token = useCameraStore((s) => s.token);
  const user = useCameraStore((s) => s.user);
  const setAuthDialogOpen = useCameraStore((s) => s.setAuthDialogOpen);

  const cityTimeHours = useEnvironmentStore((s) => s.cityTimeHours);
  const isDay = computeDayNightState(cityTimeHours).isDay;

  const [overview, setOverview] = useState<SecurityOverview | null>(null);
  const [findings, setFindings] = useState<AssessmentFinding[]>([]);
  const [users, setUsers] = useState<SecurityUserRow[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditChainEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditSearch, setAuditSearch] = useState('');
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [mfaRemaining, setMfaRemaining] = useState(0);
  const [mfaSecretOnce, setMfaSecretOnce] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCodesOnce, setRecoveryCodesOnce] = useState<string[]>([]);
  const [disablePw, setDisablePw] = useState('');
  const [cfg, setCfg] = useState<SecurityConfig | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newUser, setNewUser] = useState({ username: '', displayName: '', role: 'operator', password: '' });

  const isSecAdmin = user?.role === 'admin' || user?.role === 'security_admin';
  const isAdmin = user?.role === 'admin';
  const canAudit = isSecAdmin || user?.role === 'auditor';

  const loadTab = async (tab: SecurityTab) => {
    if (!token || !user) return;
    setError(null);
    try {
      if (tab === 'overview' && isSecAdmin) {
        const [ov, rp] = await Promise.all([securityApi.getOverview(token), securityApi.getReport(token)]);
        setOverview(ov);
        setFindings(rp.findings);
      } else if (tab === 'users' && isSecAdmin) {
        const res = await securityApi.listUsers(token);
        setUsers(res.users);
      } else if (tab === 'mfa') {
        const st = await securityApi.mfaStatus(token);
        setMfaEnabled(st.mfaEnabled);
        setMfaRemaining(st.recoveryCodesRemaining);
      } else if (tab === 'sessions') {
        const res = await securityApi.listSessions(token);
        setSessions(res.sessions);
      } else if (tab === 'audit' && canAudit) {
        const res = await securityApi.listAudit(token, auditSearch, 'ALL', 80, 0);
        setAuditEntries(res.entries);
        setAuditTotal(res.total);
      } else if (tab === 'config' && isSecAdmin) {
        const res = await securityApi.getConfig(token);
        setCfg(res.config);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load security data.');
    }
  };

  useEffect(() => {
    if (!panelOpen || !token || !user) return;
    const targetTab: SecurityTab = !isSecAdmin && activeTab === 'overview' ? 'mfa' : activeTab;
    if (targetTab !== activeTab) setActiveTab(targetTab);
    else loadTab(activeTab);
  }, [panelOpen, activeTab, token, user?.username]);

  if (!panelOpen) return null;

  const cardBg = isDay ? 'bg-white/52 border-slate-900/12' : 'bg-slate-900/58 border-white/12';
  const inputCls = `h-8 px-2.5 rounded-xl text-xs border outline-none focus:ring-2 focus:ring-[#2563eb] ${
    isDay ? 'bg-white/80 border-slate-900/15 text-slate-900' : 'bg-slate-900/80 border-white/15 text-white'
  }`;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="pointer-events-auto fixed inset-0 z-[63] flex items-center justify-center p-3 sm:p-5 bg-slate-950/55 backdrop-blur-sm"
    >
      <div className={`w-full max-w-6xl max-h-[92vh] rounded-3xl flex flex-col overflow-hidden shadow-2xl ${isDay ? 'ref-glass-day' : 'ref-glass-night'}`}>
        {/* Header */}
        <div className="px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 border-b border-current/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="w-5 h-5 text-[#2563eb]" />
            <div>
              <h2 className="text-sm font-bold leading-tight">
                Cybersecurity, RBAC, MFA & Tamper-Evident Audit Center (Phase 10)
              </h2>
              <p className="text-[10.5px] opacity-70">
                Lockout · RFC 6238 TOTP MFA · SSRF Guard · Rate Limit · Persistent Sessions · SHA-256 Audit Chain
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {overview?.auditIntegrity && (
              <span className={`px-2.5 py-1 rounded-full font-mono text-[10px] font-bold border ${overview.auditIntegrity.valid ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40' : 'bg-red-500/20 text-red-700 border-red-500/40'}`}>
                CHAIN: {overview.auditIntegrity.valid ? 'INTACT' : 'BROKEN'}
              </span>
            )}
            {user && (
              <button onClick={() => loadTab(activeTab)} className="w-8 h-8 rounded-full border border-current/15 flex items-center justify-center hover:bg-black/10">
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            )}
            <button onClick={() => setPanelOpen(false)} aria-label="Close Security Center" className="w-8 h-8 rounded-full border border-current/20 flex items-center justify-center hover:bg-black/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        {user && (
          <div className="px-5 py-2 border-b border-current/10 flex flex-wrap gap-1.5 shrink-0">
            {([
              ...(isSecAdmin ? [{ id: 'overview' as SecurityTab, label: 'Security Overview', icon: Shield }] : []),
              ...(isSecAdmin ? [{ id: 'users' as SecurityTab, label: 'Users & Roles', icon: Users }] : []),
              { id: 'mfa' as SecurityTab, label: 'MFA & Account', icon: KeyRound },
              { id: 'sessions' as SecurityTab, label: 'Sessions', icon: Lock },
              ...(canAudit ? [{ id: 'audit' as SecurityTab, label: 'Audit Log Chain', icon: FileText }] : []),
              ...(isSecAdmin ? [{ id: 'config' as SecurityTab, label: 'Security Policy', icon: Settings2 }] : []),
            ]).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => { setNotice(null); setError(null); setActiveTab(id); }}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold flex items-center gap-1.5 transition ${
                  activeTab === id ? 'bg-[#2563eb] text-white' : `${cardBg} opacity-80 hover:opacity-100`
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!user ? (
            <div className={`rounded-2xl border p-8 text-center space-y-3 ${cardBg}`}>
              <Shield className="w-8 h-8 mx-auto text-[#2563eb] opacity-80" />
              <h3 className="text-sm font-bold">Sign In Required for Security Center</h3>
              <button onClick={() => setAuthDialogOpen(true)} className="px-4 py-2 rounded-full bg-[#2563eb] text-white text-xs font-semibold inline-flex items-center gap-1.5">
                <LogIn className="w-3.5 h-3.5" />
                Sign In
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-red-800 dark:text-red-200 text-xs flex justify-between">
                  <span>{error}</span>
                  <button onClick={() => setError(null)}><X className="w-3.5 h-3.5" /></button>
                </div>
              )}
              {notice && (
                <div className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-800 dark:text-emerald-200 text-xs flex justify-between">
                  <span className="flex items-center gap-1.5"><CheckCircle2 className="w-3.5 h-3.5" />{notice}</span>
                  <button onClick={() => setNotice(null)}><X className="w-3.5 h-3.5" /></button>
                </div>
              )}

              {/* OVERVIEW */}
              {activeTab === 'overview' && overview && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                    {[
                      { l: 'Events', v: overview.summary.totalEvents },
                      { l: 'Critical', v: overview.summary.criticalEvents },
                      { l: 'High', v: overview.summary.highEvents },
                      { l: 'Failed Logins', v: overview.summary.failedLogins },
                      { l: 'Lockouts', v: overview.summary.accountLockouts },
                      { l: '403 Denied', v: overview.summary.unauthorizedAttempts },
                      { l: 'Rate Limits', v: overview.summary.rateLimitViolations },
                      { l: 'MFA Users', v: `${overview.users.mfaEnabled}/${overview.users.total}` },
                    ].map((k) => (
                      <div key={k.l} className={`p-2.5 rounded-2xl border ${cardBg}`}>
                        <div className="text-[9.5px] opacity-70">{k.l}</div>
                        <div className="text-base font-bold font-mono">{k.v}</div>
                      </div>
                    ))}
                  </div>

                  {/* Security Assessment Findings Table */}
                  <div className={`p-4 rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <div className="text-xs font-bold mb-2">Live Security Architecture Assessment Findings</div>
                    <table className="w-full text-left text-[10.5px] min-w-[700px]">
                      <thead>
                        <tr className="border-b border-current/10 opacity-70">
                          <th className="py-1.5 px-2">ID</th>
                          <th className="py-1.5 px-2">Severity</th>
                          <th className="py-1.5 px-2">Finding</th>
                          <th className="py-1.5 px-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10">
                        {findings.map((f) => (
                          <tr key={f.id}>
                            <td className="py-1.5 px-2 font-mono font-bold">{f.id}</td>
                            <td className="py-1.5 px-2"><span className={`px-2 py-0.5 rounded-full font-mono text-[9px] font-bold border ${SEV_BADGE[f.severity.split(' ')[0]] || SEV_BADGE.MEDIUM}`}>{f.severity}</span></td>
                            <td className="py-1.5 px-2"><div>{f.issue}</div><div className="text-[9.5px] opacity-70">{f.fix}</div></td>
                            <td className="py-1.5 px-2 font-mono text-[10px] font-bold">{f.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Recent Events */}
                  <div className={`p-4 rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <div className="text-xs font-bold mb-2">Recent Security Events ({overview.events.length})</div>
                    <table className="w-full text-left text-[10.5px] min-w-[680px]">
                      <thead>
                        <tr className="border-b border-current/10 opacity-70">
                          <th className="py-1.5 px-2">Time / ID</th>
                          <th className="py-1.5 px-2">Severity</th>
                          <th className="py-1.5 px-2">Category</th>
                          <th className="py-1.5 px-2">Actor / Detail</th>
                          <th className="py-1.5 px-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10 font-mono">
                        {overview.events.length === 0 ? (
                          <tr><td colSpan={5} className="py-6 text-center opacity-65 font-sans">No security events recorded yet.</td></tr>
                        ) : (
                          overview.events.slice(0, 20).map((ev) => (
                            <tr key={ev.id}>
                              <td className="py-1.5 px-2">{ev.id} · {new Date(ev.timestamp).toLocaleTimeString()}</td>
                              <td className="py-1.5 px-2"><span className={`px-1.5 py-0.5 rounded-full text-[9px] border ${SEV_BADGE[ev.severity] || SEV_BADGE.INFO}`}>{ev.severity}</span></td>
                              <td className="py-1.5 px-2">{ev.category}</td>
                              <td className="py-1.5 px-2 font-sans">{ev.actor} — {ev.description}</td>
                              <td className="py-1.5 px-2">{ev.status}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* USERS & ROLES */}
              {activeTab === 'users' && isSecAdmin && token && (
                <div className="space-y-4">
                  {isAdmin && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setError(null);
                        try {
                          await securityApi.createUser(token, newUser);
                          setNotice(`Created user '${newUser.username}'.`);
                          setNewUser({ username: '', displayName: '', role: 'operator', password: '' });
                          loadTab('users');
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Unable to create user.');
                        }
                      }}
                      className={`p-4 rounded-2xl border grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs ${cardBg}`}
                    >
                      <input value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} placeholder="username" required className={`${inputCls} font-mono`} />
                      <input value={newUser.displayName} onChange={(e) => setNewUser({ ...newUser, displayName: e.target.value })} placeholder="Display Name" required className={inputCls} />
                      <select value={newUser.role} onChange={(e) => setNewUser({ ...newUser, role: e.target.value })} className={inputCls}>
                        <option value="operator">operator</option>
                        <option value="security_admin">security_admin</option>
                        <option value="traffic_admin">traffic_admin</option>
                        <option value="ai_engineer">ai_engineer</option>
                        <option value="maintenance_engineer">maintenance_engineer</option>
                        <option value="auditor">auditor</option>
                        <option value="admin">admin</option>
                      </select>
                      <input type="password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} placeholder="Strong Password (10+)" required className={inputCls} />
                      <button type="submit" className="h-8 rounded-xl bg-[#2563eb] text-white font-semibold">Create User</button>
                    </form>
                  )}

                  <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <table className="w-full text-left text-[11px] min-w-[680px]">
                      <thead>
                        <tr className="border-b border-current/10 text-[9.5px] uppercase opacity-70">
                          <th className="py-2 px-3">User</th>
                          <th className="py-2 px-3">Role</th>
                          <th className="py-2 px-3">MFA</th>
                          <th className="py-2 px-3">Status / Fails</th>
                          <th className="py-2 px-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10">
                        {users.map((u) => (
                          <tr key={u.username}>
                            <td className="py-2 px-3"><div className="font-mono font-bold">{u.username}</div><div className="text-[10px] opacity-75">{u.displayName}</div></td>
                            <td className="py-2 px-3 font-mono text-[10.5px]">{u.role}</td>
                            <td className="py-2 px-3 font-mono text-[10px]">{u.mfaEnabled ? 'ON' : 'OFF'}</td>
                            <td className="py-2 px-3 font-mono text-[10px]">{u.active ? (u.lockedUntil ? 'LOCKED' : 'ACTIVE') : 'INACTIVE'} · fails={u.failedAttempts}</td>
                            <td className="py-2 px-3 text-right">
                              <div className="inline-flex gap-1.5">
                                {u.lockedUntil && (
                                  <button onClick={async () => { await securityApi.updateUser(token, u.username, { unlockAccount: true }); loadTab('users'); }} className="px-2 py-1 rounded-full bg-amber-600 text-white text-[10px]">Unlock</button>
                                )}
                                {u.username !== user?.username && (
                                  <button onClick={async () => { await securityApi.updateUser(token, u.username, { active: !u.active }); loadTab('users'); }} className="px-2 py-1 rounded-full border border-current/20 text-[10px]">
                                    {u.active ? 'Deactivate' : 'Activate'}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* MFA */}
              {activeTab === 'mfa' && token && (
                <div className={`p-5 rounded-2xl border space-y-4 text-xs ${cardBg}`}>
                  <div className="flex items-center justify-between">
                    <div className="font-bold flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-emerald-500" />TOTP Multi-Factor Authentication</div>
                    <span className="font-mono font-bold">{mfaEnabled ? `ENABLED (${mfaRemaining} recovery codes)` : 'DISABLED'}</span>
                  </div>
                  {!mfaEnabled ? (
                    <div className="space-y-3">
                      <button
                        onClick={async () => {
                          const res = await securityApi.mfaSetup(token);
                          setMfaSecretOnce(res.setupKeyOnce);
                          setNotice('Secret generated! Enter it in your authenticator app and verify a 6-digit code below.');
                        }}
                        className="px-4 py-2 rounded-full bg-[#2563eb] text-white font-semibold"
                      >
                        Start MFA Setup
                      </button>
                      {mfaSecretOnce && (
                        <div className="space-y-2">
                          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 font-mono text-[11px]">
                            One-Time Setup Key (Base32): <strong>{mfaSecretOnce}</strong>
                          </div>
                          <div className="flex gap-2">
                            <input value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} placeholder="6-digit TOTP code" className={`${inputCls} font-mono`} />
                            <button
                              onClick={async () => {
                                try {
                                  const res = await securityApi.mfaEnable(token, mfaCode);
                                  setMfaEnabled(true);
                                  setRecoveryCodesOnce(res.recoveryCodesOnce);
                                  setMfaSecretOnce(null);
                                  setMfaCode('');
                                  setNotice('MFA Enabled! Save your recovery codes below (shown once).');
                                } catch (err) {
                                  setError(err instanceof Error ? err.message : 'Invalid TOTP code.');
                                }
                              }}
                              className="px-4 py-1.5 rounded-xl bg-emerald-600 text-white font-semibold"
                            >
                              Verify & Enable
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2 items-center">
                      <input type="password" value={disablePw} onChange={(e) => setDisablePw(e.target.value)} placeholder="Current password to disable MFA" className={inputCls} />
                      <button
                        onClick={async () => {
                          try {
                            await securityApi.mfaDisable(token, disablePw);
                            setMfaEnabled(false);
                            setDisablePw('');
                            setNotice('MFA disabled after password verification.');
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Failed to disable MFA.');
                          }
                        }}
                        className="px-3.5 py-1.5 rounded-xl bg-red-600 text-white font-semibold"
                      >
                        Disable MFA
                      </button>
                    </div>
                  )}
                  {recoveryCodesOnce.length > 0 && (
                    <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 font-mono text-[11px]">
                      Recovery Codes (save now — stored hashed only):<br />
                      {recoveryCodesOnce.join('   ')}
                    </div>
                  )}
                </div>
              )}

              {/* SESSIONS */}
              {activeTab === 'sessions' && token && (
                <div className="space-y-3">
                  <div className="flex justify-end">
                    <button onClick={async () => { const r = await securityApi.revokeOthers(token); setNotice(`Revoked ${r.revokedCount} other session(s).`); loadTab('sessions'); }} className="px-3.5 py-1.5 rounded-full bg-amber-600 text-white text-xs font-semibold">
                      Log Out All Other Sessions
                    </button>
                  </div>
                  <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <table className="w-full text-left text-[10.5px] font-mono min-w-[680px]">
                      <thead>
                        <tr className="border-b border-current/10 opacity-70">
                          <th className="py-2 px-3">Ref</th>
                          <th className="py-2 px-3">User / Role</th>
                          <th className="py-2 px-3">IP</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10">
                        {sessions.map((s) => (
                          <tr key={s.jti}>
                            <td className="py-2 px-3 font-bold">{s.sessionRef}{s.isCurrent ? ' (YOU)' : ''}</td>
                            <td className="py-2 px-3">{s.username} ({s.role})</td>
                            <td className="py-2 px-3">{s.sourceIp || 'local'}</td>
                            <td className="py-2 px-3">{s.revoked ? 'REVOKED' : 'ACTIVE'}</td>
                            <td className="py-2 px-3 text-right">
                              {!s.revoked && (
                                <button onClick={async () => { await securityApi.revokeSession(token, s.jti); loadTab('sessions'); }} className="px-2.5 py-1 rounded-full border border-red-500/40 text-red-600 text-[10px]">
                                  Revoke
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* AUDIT CHAIN */}
              {activeTab === 'audit' && canAudit && token && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex gap-2">
                      <input value={auditSearch} onChange={(e) => setAuditSearch(e.target.value)} placeholder="Search audit logs…" className={inputCls} />
                      <button onClick={() => loadTab('audit')} className="px-3 h-8 rounded-xl bg-[#2563eb] text-white text-xs font-semibold">Search</button>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={async () => { const v = await securityApi.verifyAudit(token); setNotice(v.valid ? `Hash chain verified intact (${v.checkedCount} entries).` : `BROKEN at ID ${v.brokenAtId}: ${v.reason}`); }} className="px-3 h-8 rounded-full border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold">
                        Verify Hash Chain
                      </button>
                      <button onClick={() => securityApi.exportAuditCsv(token)} className="px-3 h-8 rounded-full bg-[#2563eb] text-white text-xs font-semibold inline-flex items-center gap-1">
                        <Download className="w-3.5 h-3.5" />
                        Export CSV
                      </button>
                    </div>
                  </div>
                  <div className={`rounded-2xl border overflow-x-auto ${cardBg}`}>
                    <table className="w-full text-left text-[10px] font-mono min-w-[760px]">
                      <thead>
                        <tr className="border-b border-current/10 opacity-70">
                          <th className="py-2 px-3">ID / Time</th>
                          <th className="py-2 px-3">Actor / Action</th>
                          <th className="py-2 px-3">Result</th>
                          <th className="py-2 px-3">Detail</th>
                          <th className="py-2 px-3">SHA-256</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-current/10">
                        {auditEntries.map((a) => (
                          <tr key={a.id}>
                            <td className="py-1.5 px-3">#{a.id} · {new Date(a.timestamp).toLocaleTimeString()}</td>
                            <td className="py-1.5 px-3">{a.actor} ({a.role}) · {a.action}</td>
                            <td className="py-1.5 px-3 font-bold">{a.result}</td>
                            <td className="py-1.5 px-3 font-sans">{a.detail}</td>
                            <td className="py-1.5 px-3 opacity-70">{a.entryHash.slice(0, 12)}…</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="px-3 py-1.5 text-[10px] opacity-65">Total entries: {auditTotal}</div>
                  </div>
                </div>
              )}

              {/* POLICY CONFIG */}
              {activeTab === 'config' && isSecAdmin && cfg && token && (
                <div className={`p-5 rounded-2xl border space-y-3 text-xs ${cardBg}`}>
                  <div className="font-bold">Security Policy Configuration</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    {([
                      ['maxLoginAttempts', 'Max Login Attempts'],
                      ['lockoutMinutes', 'Lockout (min)'],
                      ['sessionTimeoutMin', 'Session Timeout (min)'],
                      ['rateLimitPerMin', 'API Rate Limit (/min)'],
                      ['loginRateLimitPerMin', 'Login Rate Limit (/min)'],
                      ['auditRetentionDays', 'Audit Retention (days)'],
                    ] as const).map(([key, lbl]) => (
                      <div key={key}>
                        <label className="block text-[9.5px] uppercase opacity-75 mb-1">{lbl}</label>
                        <input type="number" value={cfg[key]} onChange={(e) => setCfg({ ...cfg, [key]: Number(e.target.value) })} className={`${inputCls} w-full font-mono`} />
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={async () => {
                      await securityApi.saveConfig(token, cfg);
                      setNotice('Security policy updated and audit-logged.');
                    }}
                    className="px-4 py-2 rounded-full bg-[#2563eb] text-white font-semibold inline-flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    Save Policy
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
