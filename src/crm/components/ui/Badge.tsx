import React from 'react';
import type { UserRole, LeadStatus } from '../../types/index.js';

export interface BadgeProps {
  children: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'neutral' | 'success' | 'warning' | 'danger' | 'info';
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({ children, variant = 'neutral', size = 'sm' }) => {
  const sizeStyles = {
    sm: 'px-2 py-0.5 text-xs',
    md: 'px-2.5 py-1 text-xs font-medium'
  };

  const variantStyles = {
    primary: 'bg-savelix-lavender text-savelix-plum border border-savelix-purple/30',
    secondary: 'bg-purple-50 text-savelix-purple border border-purple-200',
    neutral: 'bg-slate-100 text-slate-700 border border-slate-200',
    success: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    warning: 'bg-amber-50 text-amber-800 border border-amber-200',
    danger: 'bg-rose-50 text-rose-700 border border-rose-200',
    info: 'bg-blue-50 text-blue-700 border border-blue-200'
  };

  return (
    <span className={`inline-flex items-center font-medium rounded-full ${sizeStyles[size]} ${variantStyles[variant]}`}>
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
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

export const LeadStatusBadge: React.FC<{ status: LeadStatus }> = ({ status }) => {
  const statusConfig: Record<LeadStatus, { label: string; variant: BadgeProps['variant'] }> = {
    new: { label: 'New Lead', variant: 'primary' },
    contacted: { label: 'Contacted', variant: 'info' },
    follow_up: { label: 'Follow Up', variant: 'warning' },
    converted: { label: 'Converted', variant: 'success' },
    not_interested: { label: 'Not Interested', variant: 'neutral' },
    unreachable: { label: 'Unreachable', variant: 'warning' },
    rejected: { label: 'Rejected', variant: 'danger' },
    completed: { label: 'Completed', variant: 'success' }
  };

  const config = statusConfig[status] || { label: status, variant: 'neutral' };
  return <Badge variant={config.variant}>{config.label}</Badge>;
};

