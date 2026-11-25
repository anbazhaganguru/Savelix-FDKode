import { apiClient, setClientCsrfToken } from './apiClient.js';
import type { UserRole } from '../types/index.js';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  phone_e164?: string;
}

export interface LoginResponse {
  success: boolean;
  data: {
    user: AuthUser;
    csrf_token: string;
    session_expires_at: string;
  };
}

export interface OtpChallengeResponse {
  success: boolean;
  data: {
    challenge_token: string;
    message: string;
    email_hint: string;
    phone_hint?: string;
    expires_in_seconds: number;
    resend_available_in_seconds: number;
  };
}

export interface VerifyOtpResponse {
  success: boolean;
  data: {
    user: AuthUser;
    csrf_token: string;
    session_expires_at: string;
  };
}

export interface RecoveryLoginResponse {
  success: boolean;
  data: {
    user: AuthUser;
    csrf_token: string;
    notice: string;
    remaining_recovery_codes: number;
    session_expires_at: string;
  };
}

export interface MeResponse {
  success: boolean;
  data: {
    user: AuthUser;
    csrf_token: string;
  };
}

export interface LogoutResponse {
  success: boolean;
  message: string;
}

export const authService = {
  // Normal Login (Single Step, Credentials Only)
  async login(email: string, password: string): Promise<LoginResponse['data']> {
    const res = await apiClient<LoginResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
    setClientCsrfToken(res.data.csrf_token);
    return res.data;
  },

  // Authenticated Change Password Flow (Mandatory OTP)
  async requestChangePasswordOtp(): Promise<OtpChallengeResponse['data']> {
    const res = await apiClient<OtpChallengeResponse>('/api/v1/auth/change-password/request-otp', {
      method: 'POST'
    });
    return res.data;
  },

  async changePassword(payload: {
    current_password: string;
    new_password: string;
    challenge_token: string;
    otp: string;
  }): Promise<{ success: boolean; message: string }> {
    return await apiClient<{ success: boolean; message: string }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  // Forgot Password Flow (Unauthenticated + Mandatory OTP)
  async requestForgotPasswordOtp(email: string): Promise<OtpChallengeResponse['data']> {
    const res = await apiClient<OtpChallengeResponse>('/api/v1/auth/forgot-password/request-otp', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
    return res.data;
  },

  async verifyForgotPasswordOtp(
    challenge_token: string,
    otp: string
  ): Promise<{ verified: boolean; message: string }> {
    const res = await apiClient<{ success: boolean; data: { verified: boolean; message: string } }>(
      '/api/v1/auth/forgot-password/verify-otp',
      {
        method: 'POST',
        body: JSON.stringify({ challenge_token, otp })
      }
    );
    return res.data;
  },

  async resetPasswordWithOtp(payload: {
    challenge_token: string;
    otp: string;
    new_password: string;
  }): Promise<{ success: boolean; message: string }> {
    return await apiClient<{ success: boolean; message: string }>('/api/v1/auth/forgot-password/reset', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  },

  // OTP Verification & Resend (General Support)
  async verifyOtp(challenge_token: string, otp: string): Promise<VerifyOtpResponse['data']> {
    const res = await apiClient<VerifyOtpResponse>('/api/v1/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ challenge_token, otp })
    });
    setClientCsrfToken(res.data.csrf_token);
    return res.data;
  },

  async resendOtp(challenge_token: string): Promise<OtpChallengeResponse['data']> {
    const res = await apiClient<OtpChallengeResponse>('/api/v1/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ challenge_token })
    });
    return res.data;
  },

  // Emergency Break-Glass Recovery Login
  async recoveryLogin(email: string, password: string, recovery_code: string): Promise<RecoveryLoginResponse['data']> {
    const res = await apiClient<RecoveryLoginResponse>('/api/v1/auth/recovery-login', {
      method: 'POST',
      body: JSON.stringify({ email, password, recovery_code })
    });
    setClientCsrfToken(res.data.csrf_token);
    return res.data;
  },

  // Session Rehydration
  async getMe(): Promise<MeResponse['data']> {
    const res = await apiClient<MeResponse>('/api/v1/auth/me', {
      method: 'GET'
    });
    setClientCsrfToken(res.data.csrf_token);
    return res.data;
  },

  // Logout
  async logout(): Promise<void> {
    try {
      await apiClient<LogoutResponse>('/api/v1/auth/logout', {
        method: 'POST'
      });
    } finally {
      setClientCsrfToken(null);
    }
  },

  // Active Sessions
  async fetchSessions(): Promise<Array<{
    id: string;
    ip_address: string | null;
    user_agent: string | null;
    created_at: string;
    last_accessed_at: string;
    expires_at: string;
    is_current: boolean;
  }>> {
    const res = await apiClient<{
      success: boolean;
      data: {
        sessions: Array<{
          id: string;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
          last_accessed_at: string;
          expires_at: string;
          is_current: boolean;
        }>;
      };
    }>('/api/v1/auth/sessions', {
      method: 'GET'
    });
    return res.data.sessions;
  },

  async revokeSession(id: string): Promise<boolean> {
    const res = await apiClient<{
      success: boolean;
      data: { revoked: boolean; message: string };
    }>(`/api/v1/auth/sessions/${id}`, {
      method: 'DELETE'
    });
    return res.data.revoked;
  }
};
