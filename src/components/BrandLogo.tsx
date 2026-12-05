import React from 'react';

export function ChatWaveLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="40" height="40" rx="12" style={{ fill: 'var(--cw-accent, #059669)' }} />
      <path
        d="M10 21.5C12.4 17.8 15.2 17.8 17.5 21.5C19.8 25.2 22.6 25.2 25 21.5C26.5 19.1 28.2 18.2 30 18.8"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 15.5C12.4 12.2 15.2 12.2 17.5 15.5C19.8 18.8 22.6 18.8 25 15.5"
        stroke="rgba(255,255,255,0.72)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29" cy="25.5" r="2.5" fill="#FFFFFF" />
    </svg>
  );
}

const AVATAR_TONES = [
  { bg: 'var(--cw-accent-soft, #D1FAE5)', text: 'var(--cw-accent-text, #065F46)' },
  { bg: '#E0F2FE', text: '#075985' },
  { bg: '#FCE7F3', text: '#9D174D' },
  { bg: '#EDE9FE', text: '#5B21B6' },
  { bg: '#FEF3C7', text: '#92400E' },
];

export function Avatar({
  src,
  name,
  size = 'md',
  isOnline,
  onClick,
  className = '',
}: {
  src?: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  onClick?: (e: React.MouseEvent) => void;
  className?: string;
}) {
  const sizeClasses = {
    sm: 'w-8 h-8 text-xs',
    md: 'w-11 h-11 text-sm',
    lg: 'w-14 h-14 text-base',
    xl: 'w-20 h-20 text-xl',
  }[size];

  const initials = (name || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  const toneIdx =
    (name || 'U')
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % AVATAR_TONES.length;
  const tone = AVATAR_TONES[toneIdx];

  const interactiveClasses = onClick
    ? 'cursor-pointer transition-transform active:scale-95 hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cw-accent)]'
    : '';

  return (
    <div
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? `View ${name} profile photo` : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick(e as unknown as React.MouseEvent);
              }
            }
          : undefined
      }
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${sizeClasses} ${interactiveClasses} ${className}`}
    >
      {src ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          className="h-full w-full rounded-full object-cover border border-[var(--cw-border)]"
        />
      ) : (
        <div
          style={{ backgroundColor: tone.bg, color: tone.text }}
          className="flex h-full w-full items-center justify-center rounded-full font-display font-semibold border border-[var(--cw-border)]"
        >
          {initials}
        </div>
      )}
      {isOnline === true && (
        <span
          title="Online"
          style={{
            backgroundColor: 'var(--cw-accent, #10B981)',
            boxShadow: '0 0 0 2px var(--cw-surface, #FFFFFF)',
          }}
          className="absolute bottom-0 right-0 h-3 w-3 rounded-full"
        />
      )}
    </div>
  );
}
