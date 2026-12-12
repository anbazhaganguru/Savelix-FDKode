import React from 'react';
import { Info, LucideIcon } from 'lucide-react';
import { Button } from './Button.js';

export interface EmptyStateProps {
  icon?: LucideIcon;
  title: string;
  description: string;
  badge?: string;
  actionText?: string;
  onAction?: () => void;
  secondaryText?: string;
  onSecondaryAction?: () => void;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon = Info,
  title,
  description,
  badge,
  actionText,
  onAction,
  secondaryText,
  onSecondaryAction,
  className = ''
}) => {
  return (
    <div
      className={`relative overflow-hidden flex flex-col items-center justify-center text-center p-8 sm:p-14 rounded-3xl bg-white/75 backdrop-blur-xl border border-white/80 shadow-[0_8px_30px_rgb(0,0,0,0.03)] ${className}`}
    >
      {/* Subtle ambient lighting behind the icon */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-48 h-48 bg-gradient-to-tr from-savelix-purple/10 to-savelix-plum/5 rounded-full blur-2xl pointer-events-none" />

      {/* Icon Emblem with soft gradient ring */}
      <div className="relative mb-4 z-10">
        <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-gradient-to-b from-[#F7F3FA] to-[#EDE5F4] border border-[#E4DCEB] flex items-center justify-center text-savelix-plum shadow-[0_2px_8px_rgba(48,43,80,0.06),inset_0_1px_1px_rgba(255,255,255,0.8)]">
          <Icon className="w-8 h-8 sm:w-9 sm:h-9 text-savelix-purple stroke-[1.6]" />
        </div>
        <div className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-emerald-500 border-2 border-white shadow-2xs" />
      </div>

      {/* Badge Pill */}
      {badge && (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-savelix-lavender/60 text-savelix-plum border border-savelix-purple/20 mb-3 z-10 shadow-2xs">
          <span className="w-1.5 h-1.5 rounded-full bg-savelix-purple" />
          {badge}
        </span>
      )}

      {/* Title */}
      <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight max-w-md z-10">
        {title}
      </h3>

      {/* Description */}
      <p className="mt-2 text-xs sm:text-sm text-slate-500 leading-relaxed max-w-md font-medium z-10">
        {description}
      </p>

      {/* Actions */}
      {(actionText || secondaryText) && (
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3 z-10">
          {actionText && onAction && (
            <Button
              variant="primary"
              size="sm"
              onClick={onAction}
              className="shadow-xs font-bold"
            >
              {actionText}
            </Button>
          )}
          {secondaryText && onSecondaryAction && (
            <Button
              variant="outline"
              size="sm"
              onClick={onSecondaryAction}
              className="font-semibold"
            >
              {secondaryText}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
