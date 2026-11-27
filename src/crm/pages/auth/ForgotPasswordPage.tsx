import React, { useMemo, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Shield, KeyRound, Lock, Mail, ArrowRight, ArrowLeft, CheckCircle2, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.js';
import { Input } from '../../components/ui/Input.js';
import { Button } from '../../components/ui/Button.js';
import { Alert } from '../../components/ui/Alert.js';
import {
  GENERIC_PASSWORD_RESET_OTP_SENT_MESSAGE,
  validateNewPasswordPair,
  createSingleFlightRunner
} from './forgotPasswordActions.js';

export { GENERIC_PASSWORD_RESET_OTP_SENT_MESSAGE, validateNewPasswordPair };

export const ForgotPasswordPage: React.FC = () => {
  const {
    requestForgotPasswordOtp,
    verifyForgotPasswordOtp,
    resendForgotPasswordOtp,
    resetPasswordWithOtp,
    error,
    clearError
  } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState<'request_otp' | 'verify_and_reset'>('request_otp');
  const [email, setEmail] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [otp, setOtp] = useState('');
  const [isOtpVerified, setIsOtpVerified] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isResendingCode, setIsResendingCode] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Synchronous single-flight guards prevent duplicate API requests during double-clicks
  const sendRunner = useMemo(() => createSingleFlightRunner(), []);
  const verifyRunner = useMemo(() => createSingleFlightRunner(), []);
  const resendRunner = useMemo(() => createSingleFlightRunner(), []);
  const resetRunner = useMemo(() => createSingleFlightRunner(), []);

  // Step 1: Request OTP only when user explicitly clicks "Send Code"
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      return;
    }

    await sendRunner.run(async () => {
      clearError();
      setValidationError(null);
      setSuccessMessage(null);
      setIsSendingCode(true);

      try {
        const data = await requestForgotPasswordOtp(trimmedEmail);
        setChallengeToken(data.challenge_token);
        setOtp('');
        setIsOtpVerified(false);
        setNewPassword('');
        setConfirmPassword('');
        setSuccessMessage(GENERIC_PASSWORD_RESET_OTP_SENT_MESSAGE);
        setStep('verify_and_reset');
      } catch {
        // Error handled in AuthContext
      } finally {
        setIsSendingCode(false);
      }
    });
  };

  // Step 2a: Verify OTP before enabling New Password / Confirm New Password fields
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedOtp = otp.trim();
    if (isOtpVerified) {
      return;
    }
    if (!challengeToken || trimmedOtp.length !== 6) {
      setValidationError('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    await verifyRunner.run(async () => {
      clearError();
      setValidationError(null);
      setSuccessMessage(null);
      setIsVerifyingOtp(true);

      try {
        const result = await verifyForgotPasswordOtp(challengeToken, trimmedOtp);
        if (result.verified) {
          setIsOtpVerified(true);
          setSuccessMessage(result.message || 'Verification code confirmed. You may now enter your new password.');
        }
      } catch {
        setIsOtpVerified(false);
      } finally {
        setIsVerifyingOtp(false);
      }
    });
  };

  // Step 2b: Explicit resend request (respects backend lockout & cooldown; does not reset failed attempts)
  const handleResendCode = async () => {
    if (!challengeToken || isOtpVerified || verifyRunner.isRunning()) {
      return;
    }

    await resendRunner.run(async () => {
      clearError();
      setValidationError(null);
      setSuccessMessage(null);
      setIsResendingCode(true);

      try {
        await resendForgotPasswordOtp(challengeToken);
        setOtp('');
        setSuccessMessage(GENERIC_PASSWORD_RESET_OTP_SENT_MESSAGE);
      } catch {
        // Error handled in AuthContext
      } finally {
        setIsResendingCode(false);
      }
    });
  };

  // Step 3: Reset Password only after OTP verification succeeds
  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOtpVerified) {
      return;
    }

    clearError();
    setValidationError(null);

    const passwordError = validateNewPasswordPair(newPassword, confirmPassword);
    if (passwordError) {
      setValidationError(passwordError);
      return;
    }

    await resetRunner.run(async () => {
      setIsResettingPassword(true);

      try {
        const res = await resetPasswordWithOtp({
          challenge_token: challengeToken,
          otp: otp.trim(),
          new_password: newPassword
        });
        setSuccessMessage(res.message || 'Password reset successfully! Redirecting to sign in...');
        setTimeout(() => {
          navigate('/crm/login');
        }, 1500);
      } catch {
        // Error handled in AuthContext
      } finally {
        setIsResettingPassword(false);
      }
    });
  };

  const handleBackToEmail = () => {
    clearError();
    setValidationError(null);
    setSuccessMessage(null);
    setChallengeToken('');
    setOtp('');
    setIsOtpVerified(false);
    setNewPassword('');
    setConfirmPassword('');
    setStep('request_otp');
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#FAF8FC] via-[#F4F1F8] to-[#ECE7F2] flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8 antialiased selection:bg-savelix-purple/20 selection:text-savelix-plum">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center">
          <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-savelix-plum via-[#3F3666] to-savelix-purple-hover text-white flex items-center justify-center font-extrabold text-3xl shadow-[0_8px_24px_rgba(48,43,80,0.22)] ring-4 ring-white/80">
            S
          </div>
        </div>
        <h2 className="mt-4 text-center text-2xl sm:text-3xl font-extrabold text-savelix-plum tracking-tight">
          SAVELIX CRM PLATFORM
        </h2>
        <p className="mt-1 text-center text-xs font-bold text-savelix-purple uppercase tracking-wider">
          Account Password Recovery
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white/85 backdrop-blur-xl py-8 px-6 shadow-[0_16px_40px_-10px_rgba(48,43,80,0.08)] rounded-3xl sm:px-10 border border-white/80 ring-1 ring-slate-900/5">
          {/* Error Banner */}
          {(error || validationError) && (
            <div className="mb-6">
              <Alert type="error" title="Recovery Error" onDismiss={() => { clearError(); setValidationError(null); }}>
                {error || validationError}
              </Alert>
            </div>
          )}

          {/* Success Banner */}
          {successMessage && (
            <div className="mb-6">
              <Alert type="success" title="Status">
                {successMessage}
              </Alert>
            </div>
          )}

          {/* Step 1: Enter Email and Click Send Code */}
          {step === 'request_otp' && (
            <form onSubmit={handleRequestOtp} className="space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <Mail className="w-4 h-4 text-savelix-purple" />
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Step 1 of 2: Enter Email
                  </span>
                </div>
                <Link to="/crm/login" className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1">
                  <ArrowLeft className="w-3 h-3" />
                  <span>Sign In</span>
                </Link>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                Enter your registered administrator email address and click <strong>Send Code</strong> to receive a 6-digit verification code.
              </p>

              <Input
                label="Registered Email"
                type="email"
                autoComplete="email"
                required
                placeholder="name@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={isSendingCode}
                leftIcon={<Mail className="w-4 h-4" />}
              />

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="w-full"
                isLoading={isSendingCode}
                disabled={isSendingCode || !email.trim()}
                rightIcon={<ArrowRight className="w-4 h-4" />}
              >
                {isSendingCode ? 'Sending Code...' : 'Send Code'}
              </Button>
            </form>
          )}

          {/* Step 2: Verify OTP First, Then Reset Password */}
          {step === 'verify_and_reset' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-savelix-purple" />
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                    Step 2 of 2: Verify OTP & Reset
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleBackToEmail}
                  className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span>Back</span>
                </button>
              </div>

              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <Input
                  label="6-Digit Verification Code (OTP)"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  required
                  autoFocus
                  placeholder="123456"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                  disabled={isOtpVerified || isVerifyingOtp || isResettingPassword}
                  leftIcon={<KeyRound className="w-4 h-4" />}
                  className="text-center font-mono text-lg tracking-widest font-bold"
                  helperText={
                    isOtpVerified
                      ? 'Verification code confirmed.'
                      : 'Enter the 6-digit code sent to your email and click Verify OTP.'
                  }
                />

                <div className="flex items-center gap-3">
                  <Button
                    type="submit"
                    variant="secondary"
                    size="md"
                    className="flex-1"
                    isLoading={isVerifyingOtp}
                    disabled={isOtpVerified || isVerifyingOtp || otp.trim().length !== 6}
                    rightIcon={<CheckCircle2 className="w-4 h-4" />}
                  >
                    {isOtpVerified ? 'OTP Verified' : 'Verify OTP'}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="md"
                    isLoading={isResendingCode}
                    disabled={isOtpVerified || isResendingCode || isVerifyingOtp}
                    onClick={handleResendCode}
                    leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  >
                    Resend Code
                  </Button>
                </div>
              </form>

              <form onSubmit={handleResetSubmit} className="space-y-4 pt-4 border-t border-slate-100">
                <Input
                  label="New Password"
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={!isOtpVerified || isResettingPassword}
                  leftIcon={<Lock className="w-4 h-4" />}
                  helperText={
                    isOtpVerified
                      ? 'Minimum 12 characters. Use letters, numbers, and symbols.'
                      : 'Verify OTP above to enable New Password.'
                  }
                />

                <Input
                  label="Confirm New Password"
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={!isOtpVerified || isResettingPassword}
                  leftIcon={<Lock className="w-4 h-4" />}
                  helperText="Repeat new password exactly."
                />

                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  className="w-full"
                  isLoading={isResettingPassword}
                  disabled={!isOtpVerified || isResettingPassword || !newPassword || !confirmPassword}
                  rightIcon={<CheckCircle2 className="w-4 h-4" />}
                >
                  Reset Password
                </Button>
              </form>
            </div>
          )}
        </div>

        {/* Security & Audit Footer */}
        <div className="mt-6 text-center">
          <div className="flex items-center justify-center gap-1.5 text-xs text-slate-500">
            <Shield className="w-3.5 h-3.5 text-savelix-purple" />
            <span>MFA Protected • All Prior Sessions Invalidated on Reset</span>
          </div>
        </div>
      </div>
    </div>
  );
};

