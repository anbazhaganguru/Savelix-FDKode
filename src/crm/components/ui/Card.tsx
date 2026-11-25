import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  variant?: 'default' | 'muted' | 'outline';
}

export const Card: React.FC<CardProps> = ({
  children,
  variant = 'default',
  className = '',
  ...props
}) => {
  const variantStyles = {
    default: 'bg-white border-slate-200 shadow-sm',
    muted: 'bg-savelix-lilac/60 border-slate-200',
    outline: 'bg-transparent border-slate-200'
  };

  return (
    <div
      className={`rounded-xl border p-6 ${variantStyles[variant]} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
};

