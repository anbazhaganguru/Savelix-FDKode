import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'subtle';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  leftIcon,
  rightIcon,
  disabled,
  className = '',
  ...props
}) => {
  const baseStyles =
    'inline-flex items-center justify-center font-semibold rounded-xl transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-savelix-purple/30 focus-visible:ring-offset-2 disabled:opacity-40 disabled:cursor-not-allowed select-none touch-target';

  const sizeStyles = {
    sm: 'px-3 py-1.5 text-xs min-h-[38px] gap-1.5',
    md: 'px-4 py-2 text-sm min-h-[42px] gap-2',
    lg: 'px-6 py-2.5 text-base min-h-[48px] gap-2.5'
  };

  const variantStyles = {
    primary:
      'bg-gradient-to-b from-[#38325C] to-[#2B2648] hover:from-[#40396B] hover:to-[#2F294E] text-white shadow-[0_1px_3px_rgba(0,0,0,0.12),inset_0_1px_1px_rgba(255,255,255,0.2)] active:scale-[0.985] border border-[#231F3A]/70',
    secondary:
      'bg-gradient-to-b from-[#8E72B7] to-[#765A9F] hover:from-[#987EC1] hover:to-[#7E62A8] text-white shadow-[0_1px_3px_rgba(0,0,0,0.1),inset_0_1px_1px_rgba(255,255,255,0.22)] active:scale-[0.985] border border-[#684E8F]/60',
    outline:
      'border border-slate-200/90 text-slate-700 bg-white/90 hover:bg-white hover:border-slate-300 active:bg-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.03),inset_0_1px_0_rgba(255,255,255,0.9)] backdrop-blur-xs',
    ghost:
      'text-slate-600 hover:text-savelix-plum hover:bg-savelix-lavender/40 active:bg-savelix-lavender/60',
    danger:
      'bg-gradient-to-b from-rose-600 to-rose-700 text-white hover:from-rose-500 hover:to-rose-600 active:scale-[0.985] shadow-[0_1px_2px_rgba(0,0,0,0.1),inset_0_1px_1px_rgba(255,255,255,0.2)] border border-rose-800/40',
    subtle:
      'bg-savelix-lavender/50 text-savelix-plum hover:bg-savelix-lavender active:scale-[0.985] border border-savelix-purple/20 shadow-2xs'
  };

  return (
    <button
      className={`${baseStyles} ${sizeStyles[size]} ${variantStyles[variant]} ${className}`}
      disabled={disabled || isLoading}
      {...props}
    >
      {isLoading ? (
        <>
          <svg
            className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
          <span>Processing...</span>
        </>
      ) : (
        <>
          {leftIcon && <span className="inline-flex items-center flex-shrink-0">{leftIcon}</span>}
          {children}
          {rightIcon && <span className="inline-flex items-center flex-shrink-0">{rightIcon}</span>}
        </>
      )}
    </button>
  );
};
