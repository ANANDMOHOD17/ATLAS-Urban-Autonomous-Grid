import React from 'react';

interface AtlasLogoProps {
  size?: number;
  className?: string;
}

export const AtlasLogo: React.FC<AtlasLogoProps> = ({ size = 32, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="atlasLogoBg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0b1f3a" />
        <stop offset="100%" stopColor="#040d1b" />
      </linearGradient>
      <linearGradient id="atlasLogoPrism" x1="14" y1="10" x2="50" y2="54" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38bdf8" />
        <stop offset="52%" stopColor="#2563eb" />
        <stop offset="100%" stopColor="#0ea5e9" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="16" fill="url(#atlasLogoBg)" />
    <rect
      x="1.5"
      y="1.5"
      width="61"
      height="61"
      rx="14.5"
      stroke="#38bdf8"
      strokeOpacity="0.35"
      strokeWidth="1.5"
    />
    <path d="M32 11L51 50H42.2L32 28.2L21.8 50H13L32 11Z" fill="url(#atlasLogoPrism)" />
    <path d="M23.5 41.5H40.5L38 46.5H26L23.5 41.5Z" fill="#e0f2fe" fillOpacity="0.92" />
    <circle cx="32" cy="18" r="2.2" fill="#e0f2fe" />
  </svg>
);
