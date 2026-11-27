import React from 'react';
import type { UserRole, LeadStatus } from '../../types/index.js';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'neutral' | 'success' | 'warning' | 'danger' | 'info';
  size?: 'xs' | 'sm' | 'md';
  dot?: boolean;
  pulse?: boolean;
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'neutral',
  size = 'sm',
  dot = false,
  pulse = false,
  className = ''
}) => {
  const sizeStyles = {
    xs: 'px-1.5 py-0.5 text-[10px] gap-1',
    sm: 'px-2.5 py-0.5 text-xs gap-1.5',
    md: 'px-3 py-1 text-xs font-semibold gap-1.5'
  };

  const variantStyles = {
    primary: {
      wrap: 'bg-savelix-lavender/70 text-savelix-plum border border-savelix-purple/30',
      dot: 'bg-savelix-purple'
    },
    secondary: {
      wrap: 'bg-purple-50 text-savelix-purple border border-purple-200/80',
      dot: 'bg-savelix-purple-light'
    },
    neutral: {
      wrap: 'bg-slate-100 text-slate-700 border border-slate-200/80',
      dot: 'bg-slate-400'
    },
    success: {
      wrap: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
      dot: 'bg-emerald-500'
    },
    warning: {
      wrap: 'bg-amber-50 text-amber-900 border border-amber-200',
      dot: 'bg-amber-500'
    },
    danger: {
      wrap: 'bg-rose-50 text-rose-800 border border-rose-200',
      dot: 'bg-rose-500'
    },
    info: {
      wrap: 'bg-sky-50 text-sky-800 border border-sky-200',
      dot: 'bg-sky-500'
    }
  };

  const style = variantStyles[variant] || variantStyles.neutral;

  return (
    <span
      className={`inline-flex items-center font-medium rounded-full transition-colors whitespace-nowrap ${sizeStyles[size]} ${style.wrap} ${className}`}
    >
      {dot && (
        <span
          className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${style.dot} ${
            pulse ? 'animate-pulse' : ''
          }`}
        />
      )}
      {children}
    </span>
  );
};

export const RoleBadge: React.FC<{ role: UserRole }> = ({ role }) => {
  const roleConfig: Record<UserRole, { label: string; variant: BadgeProps['variant'] }> = {
    super_admin: { label: 'Super Admin', variant: 'primary' },
    admin: { label: 'Admin', variant: 'secondary' },
    clinical_coordinator: { label: 'Clinical Coordinator', variant: 'info' }
  };

  const config = roleConfig[role] || { label: role, variant: 'neutral' };
  return (
    <Badge variant={config.variant} size="xs" dot>
      {config.label}
    </Badge>
  );
};

export const LeadStatusBadge: React.FC<{ status: LeadStatus; size?: 'xs' | 'sm' | 'md' }> = ({
  status,
  size = 'sm'
}) => {
  const statusConfig: Record<
    LeadStatus,
    { label: string; variant: BadgeProps['variant']; pulse?: boolean }
  > = {
    new: { label: 'New Lead', variant: 'primary', pulse: true },
    contacted: { label: 'Contacted', variant: 'info' },
    follow_up: { label: 'Follow Up', variant: 'warning' },
    converted: { label: 'Converted', variant: 'success' },
    not_interested: { label: 'Not Interested', variant: 'neutral' },
    unreachable: { label: 'Unreachable', variant: 'warning' },
    rejected: { label: 'Rejected', variant: 'danger' },
    completed: { label: 'Completed', variant: 'success' }
  };

  const config = statusConfig[status] || { label: status, variant: 'neutral' };
  return (
    <Badge variant={config.variant} size={size} dot pulse={config.pulse}>
      {config.label}
    </Badge>
  );
};
