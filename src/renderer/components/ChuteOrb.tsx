import React, { useId } from 'react';
import { SessionStatus } from '../../shared/types';

export type OrbVisualState = 'idle' | 'listening' | 'thinking' | 'acting' | 'question';

interface ChuteOrbProps {
  status: SessionStatus;
  isListeningVoice?: boolean;
  hasQuestion?: boolean;
  dryRun?: boolean;
  onClick?: () => void;
}

export function resolveOrbState(
  status: SessionStatus,
  isListeningVoice?: boolean,
  hasQuestion?: boolean,
): OrbVisualState {
  if (hasQuestion || status === 'question') return 'question';
  if (isListeningVoice || status === 'listening') return 'listening';
  if (status === 'thinking') return 'thinking';
  if (status === 'acting' || status === 'speaking') return 'acting';
  return 'idle';
}

const STATE_META: Record<
  OrbVisualState,
  {
    label: string;
    gradA: string;
    gradB: string;
    gradC: string;
    ringColor: string;
    glow: string;
    badgeBg: string;
  }
> = {
  idle: {
    label: 'Chute Ready',
    gradA: '#38bdf8',
    gradB: '#6366f1',
    gradC: '#1e1b4b',
    ringColor: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.45)',
    badgeBg: '#0f172a',
  },
  listening: {
    label: 'Listening...',
    gradA: '#fb7185',
    gradB: '#ec4899',
    gradC: '#4c0519',
    ringColor: '#fb7185',
    glow: 'rgba(251, 113, 133, 0.6)',
    badgeBg: '#881337',
  },
  thinking: {
    label: 'Thinking...',
    gradA: '#a78bfa',
    gradB: '#6366f1',
    gradC: '#1e1b4b',
    ringColor: '#c084fc',
    glow: 'rgba(167, 139, 250, 0.6)',
    badgeBg: '#3b0764',
  },
  acting: {
    label: 'Working...',
    gradA: '#34d399',
    gradB: '#0ea5e9',
    gradC: '#064e3b',
    ringColor: '#34d399',
    glow: 'rgba(52, 211, 153, 0.6)',
    badgeBg: '#064e3b',
  },
  question: {
    label: 'Needs Input',
    gradA: '#fbbf24',
    gradB: '#f97316',
    gradC: '#451a03',
    ringColor: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.72)',
    badgeBg: '#78350f',
  },
};

export const ChuteOrb: React.FC<ChuteOrbProps> = ({
  status,
  isListeningVoice,
  hasQuestion,
  dryRun,
  onClick,
}) => {
  const uid = useId().replace(/:/g, '');
  const state = resolveOrbState(status, isListeningVoice, hasQuestion);
  const meta = STATE_META[state];

  return (
    <button
      type="button"
      onClick={onClick}
      title={`${meta.label} — Click to expand Chute HUD`}
      aria-label={`Chute Orb (${meta.label}) — Click to expand HUD`}
      className="no-drag group relative w-[86px] h-[86px] flex items-center justify-center focus:outline-none chute-orb-enter cursor-pointer select-none"
    >
      {/* Listening sonar wave rings */}
      {state === 'listening' && (
        <>
          <span className="absolute inset-2 rounded-full border-2 border-rose-400/70 chute-orb-sonar" />
          <span
            className="absolute inset-2 rounded-full border-2 border-sky-400/50 chute-orb-sonar"
            style={{ animationDelay: '0.55s' }}
          />
        </>
      )}

      {/* Question attention halo */}
      {state === 'question' && (
        <span className="absolute inset-1.5 rounded-full border-2 border-amber-400/80 chute-orb-sonar" />
      )}

      {/* Main Cartoonish Glossy SVG Orb */}
      <svg
        viewBox="0 0 100 100"
        className={`w-[80px] h-[80px] transition-transform duration-300 group-hover:scale-105 ${
          state === 'question' ? 'chute-orb-bounce' : 'chute-orb-float'
        }`}
        style={{ filter: `drop-shadow(0 8px 18px ${meta.glow})` }}
      >
        <defs>
          <radialGradient id={`orb-body-${uid}`} cx="35%" cy="28%" r="70%">
            <stop offset="0%" stopColor={meta.gradA} />
            <stop offset="58%" stopColor={meta.gradB} />
            <stop offset="100%" stopColor={meta.gradC} />
          </radialGradient>
          <linearGradient id={`orb-ring-${uid}`} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="50%" stopColor={meta.ringColor} stopOpacity="0.95" />
            <stop offset="100%" stopColor="#a855f7" stopOpacity="0.85" />
          </linearGradient>
        </defs>

        {/* Orbital Ring (spins during thinking/acting) */}
        <g className={state === 'thinking' ? 'chute-orb-spin-slow' : state === 'acting' ? 'chute-orb-spin-fast' : ''}>
          <circle
            cx="50"
            cy="50"
            r="43"
            fill="none"
            stroke={`url(#orb-ring-${uid})`}
            strokeWidth={state === 'idle' ? '2.2' : '3'}
            strokeDasharray={state === 'thinking' ? '14 8 4 8' : state === 'acting' ? '22 10' : 'none'}
            strokeLinecap="round"
            opacity={state === 'idle' ? 0.55 : 0.92}
          />
          {state === 'thinking' && (
            <>
              <circle cx="50" cy="7" r="4" fill="#e9d5ff" />
              <circle cx="93" cy="50" r="3" fill="#38bdf8" />
            </>
          )}
          {state === 'acting' && (
            <>
              <circle cx="50" cy="7" r="4.2" fill="#6ee7b7" />
              <circle cx="50" cy="93" r="3.2" fill="#38bdf8" />
            </>
          )}
        </g>

        {/* Cartoonish Glossy Sphere Body */}
        <circle cx="50" cy="50" r="34" fill={`url(#orb-body-${uid})`} stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.5" />

        {/* Cute glossy highlight */}
        <ellipse cx="38" cy="33" rx="12" ry="6.5" transform="rotate(-24 38 33)" fill="#ffffff" opacity="0.26" />

        {/* Expressive Cartoon Face */}
        {state === 'idle' && (
          <g className="chute-orb-blink" style={{ transformOrigin: '50px 49px' }}>
            <ellipse cx="40" cy="49" rx="4.2" ry="5.5" fill="#f8fafc" />
            <ellipse cx="60" cy="49" rx="4.2" ry="5.5" fill="#f8fafc" />
            <circle cx="41.2" cy="47.5" r="1.6" fill="#0f172a" />
            <circle cx="61.2" cy="47.5" r="1.6" fill="#0f172a" />
            {/* Friendly subtle smile */}
            <path d="M43 60Q50 65.5 57 60" stroke="#f8fafc" strokeWidth="2.6" strokeLinecap="round" fill="none" opacity="0.9" />
          </g>
        )}

        {state === 'listening' && (
          <g>
            {/* Wide attentive eyes */}
            <circle cx="40" cy="47" r="5.5" fill="#ffffff" />
            <circle cx="60" cy="47" r="5.5" fill="#ffffff" />
            <circle cx="40" cy="47" r="2.3" fill="#0f172a" />
            <circle cx="60" cy="47" r="2.3" fill="#0f172a" />
            {/* Animated voice equalizer mouth */}
            <rect x="41" y="57" width="3" height="7" rx="1.5" fill="#fff" className="chute-eq-1" />
            <rect x="46" y="55" width="3" height="11" rx="1.5" fill="#fff" className="chute-eq-2" />
            <rect x="51" y="55" width="3" height="11" rx="1.5" fill="#fff" className="chute-eq-3" />
            <rect x="56" y="57" width="3" height="7" rx="1.5" fill="#fff" className="chute-eq-1" />
          </g>
        )}

        {state === 'thinking' && (
          <g>
            {/* Glancing-up cartoon eyes */}
            <ellipse cx="40" cy="48" rx="4.5" ry="5" fill="#f8fafc" />
            <ellipse cx="60" cy="48" rx="4.5" ry="5" fill="#f8fafc" />
            <circle cx="42" cy="45.5" r="2" fill="#0f172a" />
            <circle cx="62" cy="45.5" r="2" fill="#0f172a" />
            {/* Thinking wavy mouth */}
            <path d="M43 61Q47 58.5 50 61T57 61" stroke="#f8fafc" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          </g>
        )}

        {state === 'acting' && (
          <g>
            {/* Focused determined eyes */}
            <path d="M35 45L45 48L35 51" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M65 45L55 48L65 51" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            {/* Confident grin */}
            <path d="M42 58.5Q50 66 58 58.5" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          </g>
        )}

        {state === 'question' && (
          <g>
            {/* Curious eyes + raised eyebrow */}
            <path d="M35 41Q40 37 45 41" stroke="#fef3c7" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M55 39Q60 35 65 39" stroke="#fef3c7" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <circle cx="40" cy="48" r="5" fill="#ffffff" />
            <circle cx="60" cy="48" r="5" fill="#ffffff" />
            <circle cx="41" cy="47.5" r="2.2" fill="#0f172a" />
            <circle cx="61" cy="47.5" r="2.2" fill="#0f172a" />
            {/* Cute 'o' curious mouth */}
            <circle cx="50" cy="61" r="3.4" fill="#fef3c7" />
          </g>
        )}

        {/* Mode / Question Status Pip */}
        {state === 'question' ? (
          <g transform="translate(73, 18)">
            <circle cx="0" cy="0" r="12" fill="#f59e0b" stroke="#0f172a" strokeWidth="2.5" />
            <text
              x="0"
              y="4.5"
              textAnchor="middle"
              fill="#0f172a"
              fontSize="14"
              fontWeight="900"
              fontFamily="Inter, Segoe UI, sans-serif"
            >
              ?
            </text>
          </g>
        ) : (
          <circle
            cx="77"
            cy="77"
            r="6.5"
            fill={dryRun ? '#fbbf24' : '#34d399'}
            stroke="#020617"
            strokeWidth="2.5"
          />
        )}
      </svg>

      {/* Subtle hover status pill */}
      <span className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-slate-950/90 border border-slate-700/80 text-[9px] font-semibold tracking-wide text-slate-200 whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity">
        {meta.label}
      </span>
    </button>
  );
};
