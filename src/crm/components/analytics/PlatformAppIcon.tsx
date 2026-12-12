import React, { useId } from 'react';

export type AnalyticsPlatformIconType = 'instagram' | 'facebook' | 'youtube' | 'website';

export interface PlatformAppIconProps {
  platform: AnalyticsPlatformIconType;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlatformAppIconProps['size']>, string> = {
  sm: 'w-9 h-9 rounded-[11px]',
  md: 'w-12 h-12 rounded-[14px]',
  lg: 'w-14 h-14 rounded-2xl'
};

const ICON_PADDING_CLASSES: Record<NonNullable<PlatformAppIconProps['size']>, string> = {
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
  lg: 'w-7 h-7'
};

/**
 * iOS-inspired rounded-square app icon tiles for Analytics Hub channels.
 * Pure presentation SVG component with accessible labels and brand palettes.
 */
export const PlatformAppIcon: React.FC<PlatformAppIconProps> = ({
  platform,
  size = 'md',
  className = ''
}) => {
  const uid = useId().replace(/:/g, '');
  const boxClass = SIZE_CLASSES[size];
  const glyphClass = ICON_PADDING_CLASSES[size];

  if (platform === 'instagram') {
    const gradId = `ig-grad-${uid}`;
    return (
      <div
        aria-hidden="true"
        className={`relative inline-flex items-center justify-center flex-shrink-0 overflow-hidden shadow-[0_6px_14px_-3px_rgba(221,42,123,0.38)] ring-1 ring-inset ring-white/25 ${boxClass} ${className}`}
        style={{
          background:
            'radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285aeb 90%)'
        }}
      >
        <svg viewBox="0 0 24 24" className={`${glyphClass} drop-shadow-xs`} fill="none">
          <defs>
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect
            x="3.25"
            y="3.25"
            width="17.5"
            height="17.5"
            rx="5"
            stroke="#FFFFFF"
            strokeWidth="2"
            fill={`url(#${gradId})`}
          />
          <circle cx="12" cy="12" r="4" stroke="#FFFFFF" strokeWidth="2" />
          <circle cx="17.25" cy="6.75" r="1.25" fill="#FFFFFF" />
        </svg>
      </div>
    );
  }

  if (platform === 'facebook') {
    return (
      <div
        aria-hidden="true"
        className={`relative inline-flex items-end justify-center flex-shrink-0 overflow-hidden shadow-[0_6px_14px_-3px_rgba(24,119,242,0.38)] ring-1 ring-inset ring-white/25 ${boxClass} ${className}`}
        style={{
          background: 'linear-gradient(180deg, #1E88FF 0%, #1877F2 60%, #0F5FD1 100%)'
        }}
      >
        <svg viewBox="0 0 24 24" className="w-[72%] h-[82%]" fill="none">
          <path
            d="M14.8 24v-8.8h2.95l.44-3.44H14.8V9.56c0-1 .28-1.67 1.7-1.67h1.82V4.82c-.31-.04-1.4-.14-2.66-.14-2.63 0-4.43 1.6-4.43 4.55v2.53H8.26v3.44h2.97V24h3.57Z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    );
  }

  if (platform === 'youtube') {
    return (
      <div
        aria-hidden="true"
        className={`relative inline-flex items-center justify-center flex-shrink-0 overflow-hidden shadow-[0_6px_14px_-3px_rgba(239,68,68,0.38)] ring-1 ring-inset ring-white/25 ${boxClass} ${className}`}
        style={{
          background: 'linear-gradient(160deg, #FF1A1A 0%, #E60000 55%, #C40014 100%)'
        }}
      >
        <svg viewBox="0 0 24 24" className={glyphClass} fill="none">
          <path
            d="M9.6 7.45c0-.66.72-1.06 1.28-.72l7.15 4.28c.55.33.55 1.13 0 1.46l-7.15 4.28c-.56.34-1.28-.06-1.28-.72V7.45Z"
            fill="#FFFFFF"
          />
        </svg>
      </div>
    );
  }

  // Website (browser + globe identity in SAVELIX emerald-teal)
  return (
    <div
      aria-hidden="true"
      className={`relative inline-flex items-center justify-center flex-shrink-0 overflow-hidden shadow-[0_6px_14px_-3px_rgba(16,185,129,0.32)] ring-1 ring-inset ring-white/25 ${boxClass} ${className}`}
      style={{
        background: 'linear-gradient(155deg, #10B981 0%, #059669 55%, #047857 100%)'
      }}
    >
      <svg viewBox="0 0 24 24" className={glyphClass} fill="none">
        <circle cx="12" cy="12" r="8.25" stroke="#FFFFFF" strokeWidth="1.9" />
        <ellipse cx="12" cy="12" rx="3.7" ry="8.25" stroke="#FFFFFF" strokeWidth="1.6" />
        <path d="M4.2 9.4h15.6M4.2 14.6h15.6" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </div>
  );
};
