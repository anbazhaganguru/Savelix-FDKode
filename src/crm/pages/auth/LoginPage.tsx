import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { Shield, Lock, Mail, ArrowRight, AlertTriangle, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Input } from '../../components/ui/Input.js';
import { Button } from '../../components/ui/Button.js';
import { Alert } from '../../components/ui/Alert.js';

export const LoginPage: React.FC = () => {
  const { isAuthenticated, login, recoveryLogin, error, clearError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // If already logged in, redirect
  useEffect(() => {
    if (isAuthenticated) {
      const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/crm/dashboard';
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, navigate, location]);

  // Auth Mode: 'credentials' | 'break_glass'
  const [mode, setMode] = useState<'credentials' | 'break_glass'>('credentials');

  // Credentials State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Emergency Recovery Code State
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  // Normal Login Submit
  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setIsSubmitting(true);
    try {
      await login(email.trim(), password);
      const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/crm/dashboard';
      navigate(from, { replace: true });
    } catch {
      // Error is caught and surfaced via AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  // Emergency Break-Glass Recovery Submit
  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearError();
    setIsSubmitting(true);
    try {
      const res = await recoveryLogin(email.trim(), password, recoveryCode.trim());
      setRecoveryNotice(res.notice);
      setTimeout(() => {
        const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/crm/dashboard';
        navigate(from, { replace: true });
      }, 1200);
    } catch {
      // Error is caught and surfaced via AuthContext
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#FAF8FC] via-[#F4F1F8] to-[#ECE7F2] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 antialiased selection:bg-savelix-purple/20 selection:text-savelix-plum">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        {/* Brand Emblem */}
        <div className="flex justify-center">
          <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-savelix-plum via-[#3F3666] to-savelix-purple-hover text-white flex items-center justify-center font-extrabold text-3xl shadow-[0_8px_24px_rgba(48,43,80,0.22)] ring-4 ring-white/80">
            S
          </div>
        </div>
        <h2 className="mt-4 text-center text-2xl sm:text-3xl font-extrabold text-savelix-plum tracking-tight">
          SAVELIX CRM PLATFORM
        </h2>
        <p className="mt-1 text-center text-xs font-bold text-savelix-purple uppercase tracking-wider">
          Centralized Lead Management & Operations
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white/85 backdrop-blur-xl py-8 px-6 shadow-[0_16px_40px_-10px_rgba(48,43,80,0.08)] rounded-3xl sm:px-10 border border-white/80 ring-1 ring-slate-900/5">
          {/* Error Banner */}
          {error && (
            <div className="mb-6">
              <Alert type="error" title="Authentication Error" onDismiss={clearError}>
                {error}
              </Alert>
            </div>
          )}

          {/* Recovery Notice */}
          {recoveryNotice && (
            <div className="mb-6">
              <Alert type="warning" title="Emergency Access Activated">
                {recoveryNotice}
              </Alert>
            </div>
          )}

          {/* Normal Login: Email & Password */}
          {mode === 'credentials' && (
            <form onSubmit={handleCredentialsSubmit} className="space-y-5">
              <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                <div className="w-6 h-6 rounded-lg bg-savelix-lavender text-savelix-purple flex items-center justify-center">
                  <Lock className="w-3.5 h-3.5" />
                </div>
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  Staff Administrator Sign In
                </span>
              </div>

              <Input
                label="Admin Email / Username"
                type="email"
                autoComplete="email"
                required
                placeholder="director@savelixclinic.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                leftIcon={<Mail className="w-4 h-4" />}
                helperText="Registered administrator or coordinator address."
              />

              <div>
                <Input
                  label="Password"
                  type="password"
                  autoComplete="current-password"
                  required
                  placeholder="••••••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  leftIcon={<Lock className="w-4 h-4" />}
                  helperText="Argon2id protected credential."
                />
                <div className="flex justify-end mt-1.5">
                  <Link
                    to="/crm/forgot-password"
                    className="text-xs text-savelix-purple hover:text-savelix-plum font-bold hover:underline"
                  >
                    Forgot Password?
                  </Link>
                </div>
              </div>

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="w-full font-bold shadow-xs py-2.5"
                isLoading={isSubmitting}
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                Sign In to CRM Dashboard
              </Button>

              {/* Emergency Break-Glass Link */}
              <div className="pt-3.5 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => {
                    clearError();
                    setMode('break_glass');
                  }}
                  className="text-xs text-slate-500 hover:text-savelix-purple font-semibold flex items-center justify-center gap-1.5 mx-auto transition-colors"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                  <span>Emergency Break-Glass Recovery</span>
                </button>
              </div>
            </form>
          )}

          {/* Emergency Break-Glass Recovery Mode */}
          {mode === 'break_glass' && (
            <form onSubmit={handleRecoverySubmit} className="space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-amber-200">
                <div className="flex items-center gap-2 text-amber-800">
                  <AlertTriangle className="w-4 h-4 text-amber-600" />
                  <span className="text-xs font-bold uppercase tracking-wider">
                    Emergency Break-Glass Recovery
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    clearError();
                    setMode('credentials');
                  }}
                  className="text-xs text-slate-500 hover:text-slate-800 font-semibold flex items-center gap-1 transition-colors"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Back to Sign In</span>
                </button>
              </div>

              <div className="bg-amber-50 rounded-xl p-3 text-xs text-amber-900 border border-amber-200 shadow-2xs leading-relaxed">
                <strong>Notice:</strong> Emergency recovery is permanently recorded in security audit logs and immediately burns the recovery code.
              </div>

              <Input
                label="Admin Email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                leftIcon={<Mail className="w-4 h-4" />}
              />

              <Input
                label="Master Password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                leftIcon={<Lock className="w-4 h-4" />}
              />

              <Input
                label="Emergency Recovery Code"
                type="text"
                required
                placeholder="SAVELIX-RC-XXXXXXXX"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())}
                leftIcon={<Shield className="w-4 h-4 text-amber-600" />}
                className="font-mono tracking-wider font-bold"
                helperText="Single-use emergency break-glass code from the secure physical vault."
              />

              <Button
                type="submit"
                variant="danger"
                size="md"
                className="w-full bg-amber-600 hover:bg-amber-700 active:bg-amber-800 font-bold"
                isLoading={isSubmitting}
                disabled={!recoveryCode.trim()}
              >
                Authenticate via Emergency Recovery
              </Button>
            </form>
          )}
        </div>

        {/* Security & Audit Footer */}
        <div className="mt-6 text-center">
          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500 font-medium">
            <Shield className="w-3.5 h-3.5 text-savelix-purple" />
            <span>Server-enforced RBAC • HttpOnly Sessions • Audit Monitored</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Unauthorized access attempts are logged and reported.
          </p>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
