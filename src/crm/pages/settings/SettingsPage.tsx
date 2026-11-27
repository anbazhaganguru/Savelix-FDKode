import React, { useState, useEffect } from 'react';
import {
  Key,
  Lock,
  CheckCircle2,
  AlertTriangle,
  FileText,
  Database,
  KeyRound,
  ArrowRight,
  Laptop,
  Trash2,
  RefreshCw,
  Activity,
  ChevronDown
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Card } from '../../components/ui/Card.js';
import { RoleBadge, Badge } from '../../components/ui/Badge.js';
import { Input } from '../../components/ui/Input.js';
import { Button } from '../../components/ui/Button.js';
import { Alert } from '../../components/ui/Alert.js';
import { authService } from '../../services/authService.js';
import { leadService, type AuditLogEntry } from '../../services/leadService.js';

interface SessionItem {
  id: string;
  ip_address: string | null;
  user_agent: string | null;
  created_at: string;
  last_accessed_at: string;
  expires_at: string;
  is_current: boolean;
}

export const SettingsPage: React.FC = () => {
  const { user, requestChangePasswordOtp, changePassword, error, clearError } = useAuth();

  // Change Password State
  const [step, setStep] = useState<'idle' | 'otp_requested'>('idle');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [emailHint, setEmailHint] = useState('');
  const [otp, setOtp] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Active Sessions State
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [isSessionsLoading, setIsSessionsLoading] = useState(false);
  const [sessionActionMsg, setSessionActionMsg] = useState<string | null>(null);

  // Audit Logs State (Progressive Pagination)
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [hasMoreLogs, setHasMoreLogs] = useState(false);
  const [isLogsLoading, setIsLogsLoading] = useState(false);
  const [isLogsLoadingMore, setIsLogsLoadingMore] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  const loadSessions = () => {
    setIsSessionsLoading(true);
    authService
      .fetchSessions()
      .then((data) => setSessions(data))
      .catch((err) => console.error('Failed to load sessions', err))
      .finally(() => setIsSessionsLoading(false));
  };

  const loadAuditLogs = () => {
    setIsLogsLoading(true);
    setLogsError(null);
    leadService
      .fetchAuditLogs(5, 0)
      .then((data) => {
        setAuditLogs(data.logs);
        setAuditTotal(data.total);
        setHasMoreLogs(data.has_more);
      })
      .catch((err) => {
        console.error('Failed to load audit logs', err);
        setLogsError('Failed to load audit events. Please try again.');
      })
      .finally(() => setIsLogsLoading(false));
  };

  const handleSeeMoreAuditLogs = () => {
    if (isLogsLoadingMore || !hasMoreLogs) return;
    setIsLogsLoadingMore(true);
    setLogsError(null);
    leadService
      .fetchAuditLogs(10, auditLogs.length)
      .then((data) => {
        setAuditLogs((prev) => {
          const existingIds = new Set(prev.map((l) => l.id));
          const uniqueNew = data.logs.filter((l) => !existingIds.has(l.id));
          return [...prev, ...uniqueNew];
        });
        setAuditTotal(data.total);
        setHasMoreLogs(data.has_more);
      })
      .catch((err) => {
        console.error('Failed to load additional audit logs', err);
        setLogsError('Failed to fetch additional audit records.');
      })
      .finally(() => setIsLogsLoadingMore(false));
  };

  useEffect(() => {
    loadSessions();
    loadAuditLogs();
  }, []);

  const handleRevokeSession = async (sessionId: string) => {
    try {
      setSessionActionMsg(null);
      const success = await authService.revokeSession(sessionId);
      if (success) {
        setSessionActionMsg('Session terminated successfully.');
        loadSessions();
      }
    } catch (err: unknown) {
      const e = err as { message?: string };
      setSessionActionMsg(e.message || 'Failed to revoke session.');
    }
  };

  const securityPolicies = [
    {
      title: 'Credential Verification Policy',
      status: 'Enforced',
      desc: 'Normal CRM login uses single-step Argon2id credential verification directly establishing secure sessions.',
      icon: Key
    },
    {
      title: 'Mandatory OTP for Password Changes',
      status: 'Enforced',
      desc: 'All password updates require a verified 6-digit OTP dispatched to the registered management phone. Prior sessions on other devices are automatically revoked.',
      icon: KeyRound
    },
    {
      title: 'Session Management & Storage Policy',
      status: 'Compliant',
      desc: 'Zero tokens in localStorage or sessionStorage. Browser relies exclusively on HttpOnly, SameSite, Secure cookies and in-memory CSRF tokens.',
      icon: Lock
    },
    {
      title: 'Emergency Break-Glass Recovery',
      status: 'Provisioned',
      desc: 'Cryptographically generated recovery codes stored in physical safe for disaster recovery when SMS telecommunications fail.',
      icon: AlertTriangle
    },
    {
      title: 'Audit Logging & Access Accountability',
      status: 'Active',
      desc: 'All authentication events, lead reads, phone lookups, and status updates record actor, action, timestamp, and IP in the immutable database audit trail.',
      icon: FileText
    }
  ];

  // Step 1: Request OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setFormError(null);
    setFormSuccess(null);
    setIsSubmitting(true);
    try {
      const data = await requestChangePasswordOtp();
      setChallengeToken(data.challenge_token);
      setEmailHint(data.email_hint || '');
      setStep('otp_requested');
    } catch {
      // Error handled by AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  // Step 2: Submit Change Password
  const handleSubmitChange = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setFormError(null);
    setFormSuccess(null);

    if (newPassword.length < 12) {
      setFormError('New password must be at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setFormError('New password and confirmation do not match.');
      return;
    }
    if (newPassword === currentPassword) {
      setFormError('New password must be different from current password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        challenge_token: challengeToken,
        otp: otp.trim()
      });
      setFormSuccess(res.message || 'Password changed successfully! All other active sessions have been invalidated.');
      setStep('idle');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setOtp('');
      setChallengeToken('');
      loadSessions();
    } catch {
      // Error handled by AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatUserAgent = (ua: string | null) => {
    if (!ua) return 'Standard Web Client';
    if (ua.includes('Chrome')) return 'Google Chrome';
    if (ua.includes('Firefox')) return 'Mozilla Firefox';
    if (ua.includes('Safari')) return 'Apple Safari';
    if (ua.includes('Edge')) return 'Microsoft Edge';
    return ua.slice(0, 30);
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Header */}
      <div>
        <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
          Admin & System Settings
        </h2>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Authorized personnel profile, access controls, active device sessions, and platform security audit logs.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* User Profile & Password Column */}
        <div className="lg:col-span-1 space-y-6">
          {/* User Profile Card */}
          <Card variant="elevated" className="border-slate-200/90">
            <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-savelix-plum to-savelix-purple-hover text-white flex items-center justify-center font-bold text-xl shadow-xs ring-2 ring-savelix-lavender">
                {user?.full_name?.charAt(0) || 'U'}
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">{user?.full_name || 'Admin User'}</h3>
                <div className="mt-1">
                  {user && <RoleBadge role={user.role} />}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              <div>
                <span className="text-slate-400 block font-medium">Email Address</span>
                <span className="font-bold text-slate-800 text-sm">{user?.email}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">Registered Management Phone</span>
                <span className="font-mono font-semibold text-slate-800">{user?.phone_e164 || '••••••3210'}</span>
              </div>
              <div>
                <span className="text-slate-400 block font-medium">User Identifier (UUID)</span>
                <span className="font-mono text-slate-500 text-[11px] break-all bg-slate-50 p-2 rounded-lg border border-slate-100 block mt-1">
                  {user?.id}
                </span>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-100">
              <div className="flex items-center gap-2 text-xs text-emerald-800 bg-emerald-50/90 p-3 rounded-xl border border-emerald-200 shadow-2xs font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0" />
                <span>Session Verified via HttpOnly Cookie</span>
              </div>
            </div>
          </Card>

          {/* Change Password Card */}
          <Card variant="elevated" className="border-slate-200/90">
            <div className="flex items-center gap-2.5 pb-3.5 border-b border-slate-100">
              <div className="w-8 h-8 rounded-xl bg-savelix-lavender text-savelix-purple flex items-center justify-center">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Change Password</h3>
                <p className="text-[11px] text-slate-400">2FA OTP Protected</p>
              </div>
            </div>

            <p className="text-xs text-slate-600 mt-3 leading-relaxed">
              Updating your password requires current password verification and mandatory email OTP confirmation.
            </p>

            {(error || formError) && (
              <div className="mt-3">
                <Alert type="error" title="Password Change Failed" onDismiss={() => { clearError(); setFormError(null); }}>
                  {error || formError}
                </Alert>
              </div>
            )}
            {formSuccess && (
              <div className="mt-3">
                <Alert type="success" title="Success" onDismiss={() => setFormSuccess(null)}>
                  {formSuccess}
                </Alert>
              </div>
            )}

            {step === 'idle' ? (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full text-xs font-bold"
                  onClick={handleRequestOtp}
                  isLoading={isSubmitting}
                  rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                >
                  Request Verification OTP
                </Button>
              </div>
            ) : (
              <form onSubmit={handleSubmitChange} className="mt-4 space-y-3.5">
                <div className="bg-savelix-lilac/80 rounded-xl p-3 text-[11px] text-savelix-plum border border-savelix-border/70 shadow-2xs">
                  OTP dispatched to registered email address{' '}
                  <strong className="font-bold text-slate-900">{emailHint || user?.email || 'on file'}</strong>.
                </div>

                <Input
                  label="Current Password"
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  leftIcon={<Lock className="w-3.5 h-3.5" />}
                  className="text-xs py-1.5"
                />

                <Input
                  label="New Password"
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  leftIcon={<Lock className="w-3.5 h-3.5" />}
                  helperText="Min. 12 characters"
                  className="text-xs py-1.5"
                />

                <Input
                  label="Confirm New Password"
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  leftIcon={<Lock className="w-3.5 h-3.5" />}
                  className="text-xs py-1.5"
                />

                <Input
                  label="6-Digit OTP"
                  type="text"
                  maxLength={6}
                  required
                  placeholder="123456"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  leftIcon={<KeyRound className="w-3.5 h-3.5" />}
                  className="text-center font-mono font-bold tracking-widest text-xs py-1.5"
                />

                <div className="flex items-center gap-2 pt-2">
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    className="flex-1 text-xs font-bold"
                    isLoading={isSubmitting}
                    disabled={otp.length !== 6 || !currentPassword || !newPassword || !confirmPassword}
                  >
                    Update Password
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-xs text-slate-500"
                    onClick={() => setStep('idle')}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </Card>
        </div>

        {/* Sessions & Audit History Column */}
        <div className="lg:col-span-2 space-y-6">
          {/* Active Sessions Management Card */}
          <Card variant="elevated" className="border-slate-200/90">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-savelix-lavender text-savelix-purple flex items-center justify-center">
                  <Laptop className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">Active Device Sessions</h3>
                  <p className="text-xs text-slate-500">Live authenticated browser sessions connected to your account</p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={loadSessions}
                isLoading={isSessionsLoading}
                leftIcon={<RefreshCw className={`w-3 h-3 ${isSessionsLoading ? 'animate-spin' : ''}`} />}
                className="text-xs font-semibold rounded-xl"
              >
                Refresh
              </Button>
            </div>

            {sessionActionMsg && (
              <div className="mt-3 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl text-xs font-medium shadow-2xs">
                {sessionActionMsg}
              </div>
            )}

            <div className="mt-3 divide-y divide-slate-100">
              {sessions.length > 0 ? (
                sessions.map((sess) => (
                  <div key={sess.id} className="py-3.5 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-800">
                          {formatUserAgent(sess.user_agent)}
                        </span>
                        {sess.is_current && (
                          <Badge variant="success" size="xs" dot>Current Device</Badge>
                        )}
                      </div>
                      <div className="text-slate-400 font-mono text-[11px] flex items-center gap-2">
                        <span>IP: {sess.ip_address || '127.0.0.1'}</span>
                        <span>•</span>
                        <span>Accessed: {new Date(sess.last_accessed_at).toLocaleTimeString()}</span>
                      </div>
                    </div>

                    {!sess.is_current && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRevokeSession(sess.id)}
                        className="text-rose-600 hover:text-rose-800 hover:bg-rose-50 text-xs py-1 font-semibold rounded-xl"
                        leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                      >
                        Revoke
                      </Button>
                    )}
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-400 py-6 text-center">
                  {isSessionsLoading ? 'Loading sessions...' : 'No other active sessions found.'}
                </p>
              )}
            </div>
          </Card>

          {/* Recent Security Audit Log Card */}
          <Card variant="elevated" className="border-slate-200/90">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-savelix-lavender/70 text-savelix-plum flex items-center justify-center">
                  <Activity className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">Security Audit Activity</h3>
                  <p className="text-xs text-slate-500">Immutable ledger events recorded in audit_logs</p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={loadAuditLogs}
                isLoading={isLogsLoading}
                leftIcon={<RefreshCw className={`w-3 h-3 ${isLogsLoading ? 'animate-spin' : ''}`} />}
                className="text-xs font-semibold rounded-xl"
              >
                Refresh
              </Button>
            </div>

            {logsError && (
              <div className="mt-3 p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl text-xs flex items-center justify-between gap-2 shadow-2xs font-medium">
                <span>{logsError}</span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={loadAuditLogs}
                  className="text-xs py-0.5 px-2 text-rose-700 border-rose-300 hover:bg-rose-100 font-semibold"
                >
                  Retry
                </Button>
              </div>
            )}

            <div className="mt-3 overflow-x-auto">
              {auditLogs.length > 0 ? (
                <>
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-500 font-bold uppercase tracking-wider text-[11px] bg-slate-50/70">
                        <th className="py-2.5 px-3">Time</th>
                        <th className="py-2.5 px-3">Action</th>
                        <th className="py-2.5 px-3">Actor Type</th>
                        <th className="py-2.5 px-3">Outcome</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-mono text-[11px]">
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                            {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </td>
                          <td className="py-2.5 px-3 font-sans font-semibold text-slate-800">
                            {log.action}
                          </td>
                          <td className="py-2.5 px-3 text-slate-500 capitalize">
                            {log.actor_type.replace(/_/g, ' ')}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                log.outcome === 'SUCCESS'
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-rose-50 text-rose-800 border border-rose-200'
                              }`}
                            >
                              {log.outcome}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>

                  {/* Progressive Loading Controls */}
                  <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500 font-medium">
                      Showing <strong className="text-slate-800 font-mono">{auditLogs.length}</strong> of <strong className="text-slate-800 font-mono">{auditTotal}</strong> audit {auditTotal === 1 ? 'event' : 'events'}
                    </span>

                    {hasMoreLogs && auditLogs.length < auditTotal ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleSeeMoreAuditLogs}
                        isLoading={isLogsLoadingMore}
                        leftIcon={<ChevronDown className="w-3.5 h-3.5" />}
                        className="text-xs text-savelix-plum border-slate-200 hover:bg-slate-50 font-semibold"
                      >
                        See More (Load 10 more)
                      </Button>
                    ) : (
                      <span className="text-[11px] text-slate-500 font-medium">
                        All audit records loaded
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-400 py-6 text-center">
                  {isLogsLoading ? 'Loading audit records...' : 'No recent audit events.'}
                </p>
              )}
            </div>
          </Card>

          {/* Security Architecture Reference */}
          <Card variant="elevated" className="border-slate-200/90">
            <div className="flex items-center justify-between pb-3.5 border-b border-slate-100">
              <h3 className="text-sm font-bold text-slate-900 tracking-tight">Platform Security Architecture Policies</h3>
              <span className="text-[11px] font-bold text-savelix-plum bg-savelix-lavender/70 px-2.5 py-0.5 rounded-full border border-savelix-purple/20">
                OWASP ASVS Standard
              </span>
            </div>
            <div className="mt-3.5 divide-y divide-slate-100">
              {securityPolicies.map((pol) => {
                const Icon = pol.icon;
                return (
                  <div key={pol.title} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Icon className="w-3.5 h-3.5 text-savelix-purple" />
                        <span className="text-xs font-bold text-slate-900">{pol.title}</span>
                      </div>
                      <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                        {pol.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 leading-relaxed pl-5.5">
                      {pol.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </Card>

          <Card variant="muted" className="border-savelix-border/70">
            <div className="flex items-start gap-3">
              <Database className="w-5 h-5 text-savelix-plum flex-shrink-0 mt-0.5" />
              <div className="text-xs text-savelix-plum leading-relaxed">
                <p className="font-bold text-slate-900 text-sm">Authoritative Single Database Enforcement</p>
                <p className="mt-1 text-slate-600">
                  SAVELIX operates on exactly one authoritative PostgreSQL database. All mutations pass through authenticated REST endpoints under <code className="bg-white/90 px-1.5 py-0.5 rounded font-mono text-[11px] border border-savelix-border/60">/api/v1</code> and write to append-only audit logs.
                </p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
