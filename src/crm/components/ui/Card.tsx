import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  variant?: 'default' | 'muted' | 'outline' | 'elevated' | 'glass';
  hover?: boolean;
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = 'default',
  hover = false,
  className = '',
  ...props
}) => {
  const variantStyles = {
    default: 'bg-white/85 backdrop-blur-md border border-slate-200/70 shadow-[0_2px_16px_-2px_rgba(48,43,80,0.04),0_1px_2px_0_rgba(0,0,0,0.02)]',
    muted: 'bg-gradient-to-br from-[#F8F6FA]/90 via-[#F3EDF8]/60 to-[#EDE5F4]/40 border border-[#E4DCEB]/80',
    outline: 'bg-transparent border border-slate-200/90',
    elevated: 'bg-white/95 backdrop-blur-md border border-slate-200/60 shadow-[0_12px_32px_-4px_rgba(48,43,80,0.08),0_2px_8px_-1px_rgba(48,43,80,0.04)]',
    glass: 'bg-white/70 backdrop-blur-xl border border-white/80 shadow-[0_4px_24px_-2px_rgba(48,43,80,0.06),0_1px_2px_0_rgba(0,0,0,0.03)] ring-1 ring-slate-900/[0.03]'
  };

  const hoverStyle = hover
    ? 'transition-all duration-300 ease-out hover:shadow-[0_14px_34px_-6px_rgba(48,43,80,0.12)] hover:border-savelix-purple/40 hover:-translate-y-1 active:translate-y-0'
    : '';

  return (
    <div
      className={`rounded-2xl p-5 sm:p-6 ${variantStyles[variant]} ${hoverStyle} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};
