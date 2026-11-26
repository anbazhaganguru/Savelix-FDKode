import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  authService,
  type AuthUser,
  type OtpChallengeResponse,
  type RecoveryLoginResponse
} from '../services/authService.js';
import { ApiError } from '../services/apiClient.js';

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  clearError: () => void;
  login: (email: string, password: string) => Promise<AuthUser>;
  enterPreviewDemo: () => void;
  requestChangePasswordOtp: () => Promise<OtpChallengeResponse['data']>;
  changePassword: (payload: {
    current_password: string;
    new_password: string;
    challenge_token: string;
    otp: string;
  }) => Promise<{ success: boolean; message: string }>;
  requestForgotPasswordOtp: (email: string) => Promise<OtpChallengeResponse['data']>;
  verifyForgotPasswordOtp: (challengeToken: string, otp: string) => Promise<{ verified: boolean; message: string }>;
  resendForgotPasswordOtp: (challengeToken: string) => Promise<OtpChallengeResponse['data']>;
  resetPasswordWithOtp: (payload: {
    challenge_token: string;
    otp: string;
    new_password: string;
  }) => Promise<{ success: boolean; message: string }>;
  recoveryLogin: (email: string, password: string, recoveryCode: string) => Promise<RecoveryLoginResponse['data']>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const enterPreviewDemo = useCallback(() => {
    const isPreview = typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true';
    if (!isPreview) {
      return; // Strict guard: demo session can never activate in production builds
    }
    setUser({
      id: 'preview-guest',
      email: 'preview@savelixclinic.invalid',
      full_name: 'Preview Reviewer',
      role: 'super_admin' as const,
      status: 'active' as const,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
    setError(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const isPreview = typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true';
    if (isPreview) {
      setIsLoading(false);
      return;
    }
    try {
      const data = await authService.getMe();
      setUser(data.user);
      setError(null);
    } catch {
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // Normal Login (Single Step, Credentials Only)
  const login = async (email: string, password: string): Promise<AuthUser> => {
    setError(null);
    const isPreview = typeof import.meta !== 'undefined' && import.meta.env?.VITE_PREVIEW_MODE === 'true';
    if (isPreview) {
      const msg = 'Static Preview Mode: Staff authentication is disabled because no backend API server is connected.';
      setError(msg);
      throw new ApiError(0, msg, 'PREVIEW_MODE');
    }
    try {
      const res = await authService.login(email, password);
      setUser(res.user);
      return res.user;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Login failed. Please check your credentials.';
      setError(msg);
      throw err;
    }
  };

  // Change Password with mandatory OTP
  const requestChangePasswordOtp = async (): Promise<OtpChallengeResponse['data']> => {
    setError(null);
    try {
      return await authService.requestChangePasswordOtp();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to dispatch verification OTP.';
      setError(msg);
      throw err;
    }
  };

  const changePassword = async (payload: {
    current_password: string;
    new_password: string;
    challenge_token: string;
    otp: string;
  }): Promise<{ success: boolean; message: string }> => {
    setError(null);
    try {
      return await authService.changePassword(payload);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to change password. Please verify current password and OTP.';
      setError(msg);
      throw err;
    }
  };

  // Forgot Password with mandatory OTP
  const requestForgotPasswordOtp = async (email: string): Promise<OtpChallengeResponse['data']> => {
    setError(null);
    try {
      return await authService.requestForgotPasswordOtp(email);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to request password reset.';
      setError(msg);
      throw err;
    }
  };

  const verifyForgotPasswordOtp = async (
    challengeToken: string,
    otp: string
  ): Promise<{ verified: boolean; message: string }> => {
    setError(null);
    try {
      return await authService.verifyForgotPasswordOtp(challengeToken, otp);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Invalid or expired verification code.';
      setError(msg);
      throw err;
    }
  };

  const resendForgotPasswordOtp = async (challengeToken: string): Promise<OtpChallengeResponse['data']> => {
    setError(null);
    try {
      return await authService.resendOtp(challengeToken);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to resend verification code.';
      setError(msg);
      throw err;
    }
  };

  const resetPasswordWithOtp = async (payload: {
    challenge_token: string;
    otp: string;
    new_password: string;
  }): Promise<{ success: boolean; message: string }> => {
    setError(null);
    try {
      return await authService.resetPasswordWithOtp(payload);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Failed to reset password. Please check the OTP.';
      setError(msg);
      throw err;
    }
  };

  // Emergency Break-Glass Recovery
  const recoveryLogin = async (
    email: string,
    password: string,
    recoveryCode: string
  ): Promise<RecoveryLoginResponse['data']> => {
    setError(null);
    try {
      const result = await authService.recoveryLogin(email, password, recoveryCode);
      setUser(result.user);
      return result;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Emergency recovery login failed.';
      setError(msg);
      throw err;
    }
  };

  const logout = async (): Promise<void> => {
    setIsLoading(true);
    try {
      await authService.logout();
    } catch {
      // Even if server call fails, reset local auth state
    } finally {
      setUser(null);
      setIsLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        error,
        clearError,
        login,
        requestChangePasswordOtp,
        changePassword,
        requestForgotPasswordOtp,
        verifyForgotPasswordOtp,
        resendForgotPasswordOtp,
        resetPasswordWithOtp,
        recoveryLogin,
        enterPreviewDemo,
        logout,
        refreshUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
