import React from 'react';
import { AlertCircle, CheckCircle, Info, AlertTriangle, X } from 'lucide-react';

export interface AlertProps {
  type?: 'error' | 'warning' | 'success' | 'info';
  title?: string;
  children: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}

export const Alert: React.FC<AlertProps> = ({
  type = 'info',
  title,
  children,
  onDismiss,
  className = ''
}) => {
  const styles = {
    error: {
      wrapper: 'bg-rose-50/90 border-rose-200 text-rose-900',
      icon: <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0 mt-0.5" />,
      titleColor: 'text-rose-950 font-bold'
    },
    warning: {
      wrapper: 'bg-amber-50/90 border-amber-200 text-amber-900',
      icon: <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0 mt-0.5" />,
      titleColor: 'text-amber-950 font-bold'
    },
    success: {
      wrapper: 'bg-emerald-50/90 border-emerald-200 text-emerald-900',
      icon: <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />,
      titleColor: 'text-emerald-950 font-bold'
    },
    info: {
      wrapper: 'bg-savelix-lavender/50 border-savelix-purple/30 text-savelix-plum',
      icon: <Info className="w-5 h-5 text-savelix-purple flex-shrink-0 mt-0.5" />,
      titleColor: 'text-savelix-plum font-bold'
    }
  };

  const current = styles[type];

  return (
    <div
      role="alert"
      className={`rounded-xl border p-4 text-xs sm:text-sm flex gap-3 shadow-2xs ${current.wrapper} ${className}`}
    >
      {current.icon}
      <div className="flex-1 min-w-0">
        {title && <h4 className={`text-sm mb-1 tracking-tight ${current.titleColor}`}>{title}</h4>}
        <div className="leading-relaxed opacity-95">{children}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-slate-400 hover:text-slate-600 focus:outline-none p-1 rounded-lg hover:bg-black/5 -mr-1 -mt-1 transition-colors"
          aria-label="Dismiss alert"
        >
          <X className="w-4 h-4" />
        </button>
      )}
    </div>
  );
};
