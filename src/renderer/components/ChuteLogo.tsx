import React, { useId } from 'react';

interface ChuteLogoProps {
  className?: string;
}

export const ChuteLogo: React.FC<ChuteLogoProps> = ({ className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `chute-bg-${uid}`;
  const accId = `chute-acc-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="12" y1="8" x2="116" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0f172a" />
          <stop offset="100%" stopColor="#020617" />
        </linearGradient>
        <linearGradient id={accId} x1="20" y1="16" x2="108" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38bdf8" />
          <stop offset="50%" stopColor="#6366f1" />
          <stop offset="100%" stopColor="#a855f7" />
        </linearGradient>
      </defs>
      <rect
        x="6"
        y="6"
        width="116"
        height="116"
        rx="28"
        fill={`url(#${bgId})`}
        stroke={`url(#${accId})`}
        strokeWidth="4"
      />
      <g transform="rotate(-11 64 66)">
        <path d="M35 15V26" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
        <path d="M64 11V21" stroke="#6366f1" strokeWidth="2.2" strokeLinecap="round" opacity="0.5" />
        <path d="M93 15V26" stroke="#a855f7" strokeWidth="2.2" strokeLinecap="round" opacity="0.45" />
        <g stroke="#7dd3fc" strokeWidth="2" strokeLinecap="round" opacity="0.8">
          <line x1="29" y1="53" x2="47" y2="75" />
          <line x1="51" y1="47" x2="55" y2="75" />
          <line x1="77" y1="47" x2="73" y2="75" />
          <line x1="99" y1="53" x2="81" y2="75" />
        </g>
        <path d="M23 41Q64 19 105 41L99 55Q64 41 29 55Z" fill={`url(#${accId})`} />
        <path
          d="M45 31L48 48M64 28V45M83 31L80 48"
          stroke="#0f172a"
          strokeWidth="2.2"
          strokeLinecap="round"
          opacity="0.55"
        />
        <rect
          x="42"
          y="73"
          width="44"
          height="27"
          rx="5"
          fill="#0f172a"
          stroke={`url(#${accId})`}
          strokeWidth="3"
        />
        <rect x="46" y="77" width="36" height="19" rx="2.5" fill="#1e293b" />
        <path d="M58 81.5L70 87.5L63.5 89.5L61.5 94.5Z" fill="#34d399" />
        <path
          d="M35 103H93L89 109.5C88.3 110.5 87.2 111 86 111H42C40.8 111 39.7 110.5 39 109.5L35 103Z"
          fill={`url(#${accId})`}
        />
      </g>
    </svg>
  );
};
