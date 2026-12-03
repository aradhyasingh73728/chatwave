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
      <rect width="40" height="40" rx="12" fill="#059669" />
      <path
        d="M10 21.5C12.4 17.8 15.2 17.8 17.5 21.5C19.8 25.2 22.6 25.2 25 21.5C26.5 19.1 28.2 18.2 30 18.8"
        stroke="#FFFFFF"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 15.5C12.4 12.2 15.2 12.2 17.5 15.5C19.8 18.8 22.6 18.8 25 15.5"
        stroke="#A7F3D0"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="29" cy="25.5" r="2.5" fill="#ECFDF5" />
    </svg>
  );
}

const AVATAR_TONES = [
  'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200',
  'bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200',
  'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200',
  'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200',
  'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
];

export function Avatar({
  src,
  name,
  size = 'md',
  isOnline,
}: {
  src?: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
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

  return (
    <div className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${sizeClasses}`}>
      {src ? (
        <img
          src={src}
          alt={name}
          referrerPolicy="no-referrer"
          className="h-full w-full rounded-full object-cover border border-slate-200 dark:border-slate-700"
        />
      ) : (
        <div
          className={`flex h-full w-full items-center justify-center rounded-full font-display font-semibold ${AVATAR_TONES[toneIdx]}`}
        >
          {initials}
        </div>
      )}
      {isOnline === true && (
        <span
          title="Online"
          className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"
        />
      )}
    </div>
  );
}
