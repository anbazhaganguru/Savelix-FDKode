export const GENERIC_PASSWORD_RESET_OTP_SENT_MESSAGE =
  'If an active account exists for this email, a verification code has been sent.';

export function validateNewPasswordPair(newPassword: string, confirmPassword: string): string | null {
  if (newPassword.length < 12) {
    return 'New password must be at least 12 characters.';
  }
  if (newPassword !== confirmPassword) {
    return 'New password and confirmation do not match.';
  }
  return null;
}

/**
 * Ensures only one async submission executes at a time for a given action,
 * preventing accidental duplicate OTP or reset requests on rapid clicks.
 */
export function createSingleFlightRunner(): {
  isRunning: () => boolean;
  run: <T>(fn: () => Promise<T>) => Promise<{ executed: true; value: T } | { executed: false }>;
} {
  let inFlight = false;

  return {
    isRunning: () => inFlight,
    run: async <T>(fn: () => Promise<T>) => {
      if (inFlight) {
        return { executed: false } as const;
      }
      inFlight = true;
      try {
        const value = await fn();
        return { executed: true, value } as const;
      } finally {
        inFlight = false;
      }
    }
  };
}

