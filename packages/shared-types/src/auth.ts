import { z } from 'zod';

export const UserRoleSchema = z.enum(['super_admin', 'admin', 'clinical_coordinator']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const ServiceRoleSchema = z.enum(['monitoring_service']);
export type ServiceRole = z.infer<typeof ServiceRoleSchema>;

export const ActorTypeSchema = z.enum(['admin_user', 'monitoring_service', 'system']);
export type ActorType = z.infer<typeof ActorTypeSchema>;

export const AuditOutcomeSchema = z.enum(['SUCCESS', 'FAILURE']);
export type AuditOutcome = z.infer<typeof AuditOutcomeSchema>;

// User entity representation
export interface UserDTO {
  id: string;
  email: string;
  fullName: string;
  phoneE164: string;
  role: UserRole;
  isActive: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
}

// User session representation
export interface SessionDTO {
  id: string;
  userId: string;
  sessionTokenHash: string;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: string;
  lastAccessedAt: string;
  isRevoked: boolean;
  createdAt: string;
}

// Auth Request DTOs
export const LoginRequestSchema = z.object({
  email: z.string().trim().email('Invalid email address').max(255),
  password: z.string().min(1, 'Password is required')
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const VerifyOtpRequestSchema = z.object({
  challenge_token: z.string().trim().min(1, 'Challenge token is required'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be exactly 6 numeric digits')
});
export type VerifyOtpRequest = z.infer<typeof VerifyOtpRequestSchema>;

export const ResendOtpRequestSchema = z.object({
  challenge_token: z.string().trim().min(1, 'Challenge token is required')
});
export type ResendOtpRequest = z.infer<typeof ResendOtpRequestSchema>;

export const RecoveryLoginRequestSchema = z.object({
  email: z.string().trim().email('Invalid email address').max(255),
  password: z.string().min(1, 'Password is required'),
  recovery_code: z.string().trim().min(8, 'Recovery code must be at least 8 characters').max(32)
});
export type RecoveryLoginRequest = z.infer<typeof RecoveryLoginRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  current_password: z.string().min(1, 'Current password is required'),
  new_password: z.string().min(12, 'New password must be at least 12 characters').max(128),
  challenge_token: z.string().trim().min(1, 'Challenge token is required'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be exactly 6 numeric digits')
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const RequestPasswordResetSchema = z.object({
  email: z.string().trim().email('Invalid email address').max(255)
});
export type RequestPasswordReset = z.infer<typeof RequestPasswordResetSchema>;

export const ResetPasswordWithOtpSchema = z.object({
  challenge_token: z.string().trim().min(1, 'Challenge token is required'),
  otp: z.string().trim().regex(/^\d{6}$/, 'OTP must be exactly 6 numeric digits'),
  new_password: z.string().min(12, 'New password must be at least 12 characters').max(128)
});
export type ResetPasswordWithOtp = z.infer<typeof ResetPasswordWithOtpSchema>;


