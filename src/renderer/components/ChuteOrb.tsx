import React, { useId } from 'react';
import { OrbStyleId, SessionStatus } from '../../shared/types';

export type OrbVisualState = 'idle' | 'listening' | 'thinking' | 'acting' | 'question';

export interface OrbStyleMeta {
  id: OrbStyleId;
  name: string;
  tagline: string;
}

export const ORB_STYLES: OrbStyleMeta[] = [
  { id: 'chute-pilot', name: 'Chute Pilot', tagline: 'Skydiver visor orb + canopy halo' },
  { id: 'skydive-drop', name: 'Freefall Chute', tagline: 'Tilted ram-air canopy + laptop buddy' },
  { id: 'wing-glider', name: 'Para-Wing Glider', tagline: 'Angled speed wing + visor pod' },
  { id: 'astro-buddy', name: 'Astro Buddy', tagline: 'Glossy cartoon mascot with eyes' },
  { id: 'plasma-core', name: 'Plasma Core', tagline: 'Dual gyroscopic energy core' },
  { id: 'pixel-bot', name: 'Retro Pixel Bot', tagline: '8-bit CRT bot with antenna' },
  { id: 'cyber-cat', name: 'Cyber Neko', tagline: 'Neon cyber-cat with perky ears' },
  { id: 'zen-drop', name: 'Liquid Aurora', tagline: 'Minimalist breathing droplet' },
];

interface ChuteOrbProps {
  status: SessionStatus;
  style?: OrbStyleId;
  isListeningVoice?: boolean;
  hasQuestion?: boolean;
  dryRun?: boolean;
  /** Chute asks nothing at the moment. */
  god?: boolean;
  /** The microphone is open and Chute waits for these words. */
  waitsFor?: string;
  preview?: boolean;
  /** What a click does. */
  hint?: string;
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
  }
> = {
  idle: {
    label: 'Chute Ready',
    gradA: '#38bdf8',
    gradB: '#6366f1',
    gradC: '#1e1b4b',
    ringColor: '#38bdf8',
    glow: 'rgba(56, 189, 248, 0.45)',
  },
  listening: {
    label: 'Listening...',
    gradA: '#fb7185',
    gradB: '#ec4899',
    gradC: '#4c0519',
    ringColor: '#fb7185',
    glow: 'rgba(251, 113, 133, 0.6)',
  },
  thinking: {
    label: 'Thinking...',
    gradA: '#a78bfa',
    gradB: '#6366f1',
    gradC: '#1e1b4b',
    ringColor: '#c084fc',
    glow: 'rgba(167, 139, 250, 0.6)',
  },
  acting: {
    label: 'Working...',
    gradA: '#34d399',
    gradB: '#0ea5e9',
    gradC: '#064e3b',
    ringColor: '#34d399',
    glow: 'rgba(52, 211, 153, 0.6)',
  },
  question: {
    label: 'Needs Input',
    gradA: '#fbbf24',
    gradB: '#f97316',
    gradC: '#451a03',
    ringColor: '#fbbf24',
    glow: 'rgba(251, 191, 36, 0.72)',
  },
};

export const ChuteOrb: React.FC<ChuteOrbProps> = ({
  status,
  style = 'chute-pilot',
  isListeningVoice,
  hasQuestion,
  dryRun,
  god,
  waitsFor,
  preview = false,
  hint = 'Open Chute',
  onClick,
}) => {
  const uid = useId().replace(/:/g, '');
  const state = resolveOrbState(status, isListeningVoice, hasQuestion);
  const asleep = state === 'idle' && Boolean(waitsFor);
  const meta = asleep ? { ...STATE_META.idle, label: `Asleep. Say “${waitsFor}”.` } : STATE_META[state];
  // Moving without end costs a third of a processor core, all day. At rest it only moves under the pointer.
  const rest = state === 'idle' ? '' : undefined;
  const floatCls = state === 'question' ? 'chute-orb-bounce' : 'chute-orb-float';
  const spinCls = state === 'thinking' ? 'chute-orb-spin-slow' : state === 'acting' ? 'chute-orb-spin-fast' : '';

  const renderSvgBody = () => {
    // 1. Chute Pilot (Skydiver visor orb + canopy halo)
    if (style === 'chute-pilot') {
      return (
        <>
          <defs>
            <linearGradient id={`p-grad-${uid}`} x1="15" y1="10" x2="85" y2="90" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={meta.gradA} />
              <stop offset="100%" stopColor={meta.gradB} />
            </linearGradient>
          </defs>
          <path d="M22 22Q50 6 78 22L73 30Q50 20 27 30Z" fill={`url(#p-grad-${uid})`} />
          <line x1="30" y1="29" x2="36" y2="38" stroke="#94a3b8" strokeWidth="1.6" opacity="0.7" />
          <line x1="70" y1="29" x2="64" y2="38" stroke="#94a3b8" strokeWidth="1.6" opacity="0.7" />
          <circle cx="50" cy="56" r="30" fill="#0f172a" stroke={`url(#p-grad-${uid})`} strokeWidth="3.5" />
          <rect x="27" y="42" width="46" height="24" rx="12" fill="#020617" stroke={meta.ringColor} strokeOpacity="0.55" strokeWidth="1.5" />
          {state === 'idle' && (
            <g className="chute-orb-blink" style={{ transformOrigin: '50px 54px' }}>
              <rect x="35" y="48" width="9" height="11" rx="4.5" fill={meta.gradA} />
              <rect x="56" y="48" width="9" height="11" rx="4.5" fill={meta.gradA} />
            </g>
          )}
          {state === 'listening' && (
            <g>
              <rect x="34" y="50" width="4" height="8" rx="2" fill={meta.gradA} className="chute-eq-1" />
              <rect x="41" y="46" width="4" height="16" rx="2" fill="#fff" className="chute-eq-2" />
              <rect x="48" y="44" width="4" height="20" rx="2" fill={meta.gradA} className="chute-eq-3" />
              <rect x="55" y="46" width="4" height="16" rx="2" fill="#fff" className="chute-eq-2" />
              <rect x="62" y="50" width="4" height="8" rx="2" fill={meta.gradA} className="chute-eq-1" />
            </g>
          )}
          {state === 'thinking' && (
            <g>
              <circle cx="38" cy="54" r="3.6" fill={meta.gradA} className="chute-eq-1" />
              <circle cx="50" cy="54" r="3.6" fill="#fff" className="chute-eq-2" />
              <circle cx="62" cy="54" r="3.6" fill={meta.gradA} className="chute-eq-3" />
            </g>
          )}
          {state === 'acting' && (
            <g>
              <path d="M34 49L44 54L34 59" stroke={meta.gradA} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <path d="M66 49L56 54L66 59" stroke={meta.gradA} strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </g>
          )}
          {state === 'question' && (
            <text x="50" y="61" textAnchor="middle" fill="#fbbf24" fontSize="22" fontWeight="900">
              ?
            </text>
          )}
        </>
      );
    }

    // 1b. Freefall Chute (Signature -11deg tilted ram-air parachute + expressive laptop buddy)
    if (style === 'skydive-drop') {
      return (
        <>
          <defs>
            <linearGradient id={`sd-grad-${uid}`} x1="14" y1="10" x2="88" y2="92" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={meta.gradA} />
              <stop offset="100%" stopColor={meta.gradB} />
            </linearGradient>
          </defs>
          <g transform="rotate(-11 50 52)">
            {/* Freefall wind streaks */}
            <path d="M26 9V19" stroke={meta.gradA} strokeWidth="2" strokeLinecap="round" opacity={state === 'acting' ? 0.9 : 0.45} />
            <path d="M50 5V15" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity={state === 'acting' ? 0.85 : 0.4} />
            <path d="M74 9V19" stroke={meta.gradB} strokeWidth="2" strokeLinecap="round" opacity={state === 'acting' ? 0.9 : 0.45} />
            {/* Rigging lines */}
            <g stroke="#7dd3fc" strokeWidth="1.6" strokeLinecap="round" opacity="0.8">
              <line x1="21" y1="39" x2="36" y2="57" />
              <line x1="40" y1="34" x2="43" y2="57" />
              <line x1="60" y1="34" x2="57" y2="57" />
              <line x1="79" y1="39" x2="64" y2="57" />
            </g>
            {/* Ram-air skydive canopy */}
            <path d="M15 29Q50 11 85 29L80 41Q50 29 20 41Z" fill={`url(#sd-grad-${uid})`} />
            <path d="M34 21L37 35M50 18V33M66 21L63 35" stroke="#0f172a" strokeWidth="1.8" strokeLinecap="round" opacity="0.55" />
            {/* Cartoon laptop-orb buddy hanging below */}
            <rect x="30" y="55" width="40" height="26" rx="6" fill="#0f172a" stroke={`url(#sd-grad-${uid})`} strokeWidth="2.8" />
            <rect x="34" y="59" width="32" height="18" rx="3" fill="#020617" />
            {state === 'idle' && (
              <g className="chute-orb-blink" style={{ transformOrigin: '50px 68px' }}>
                <circle cx="43" cy="67" r="2.8" fill={meta.gradA} />
                <circle cx="57" cy="67" r="2.8" fill={meta.gradA} />
                <path d="M45 73Q50 76 55 73" stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round" fill="none" />
              </g>
            )}
            {state === 'listening' && (
              <g>
                <rect x="40" y="65" width="3" height="7" rx="1.5" fill={meta.gradA} className="chute-eq-1" />
                <rect x="45.5" y="62" width="3" height="12" rx="1.5" fill="#fff" className="chute-eq-2" />
                <rect x="51" y="62" width="3" height="12" rx="1.5" fill={meta.gradA} className="chute-eq-3" />
                <rect x="56.5" y="65" width="3" height="7" rx="1.5" fill="#fff" className="chute-eq-1" />
              </g>
            )}
            {state === 'thinking' && (
              <g>
                <circle cx="41" cy="68" r="2.6" fill={meta.gradA} className="chute-eq-1" />
                <circle cx="50" cy="68" r="2.6" fill="#fff" className="chute-eq-2" />
                <circle cx="59" cy="68" r="2.6" fill={meta.gradA} className="chute-eq-3" />
              </g>
            )}
            {state === 'acting' && (
              <g>
                <path d="M39 64L46 68L39 72" stroke="#34d399" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                <path d="M61 64L54 68L61 72" stroke="#34d399" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </g>
            )}
            {state === 'question' && (
              <text x="50" y="74" textAnchor="middle" fill="#fbbf24" fontSize="16" fontWeight="900">
                ?
              </text>
            )}
            {/* Laptop base deck */}
            <path d="M24 84H76L73 89.5C72.4 90.4 71.5 91 70.4 91H29.6C28.5 91 27.6 90.4 27 89.5L24 84Z" fill={`url(#sd-grad-${uid})`} />
          </g>
        </>
      );
    }

    // 1c. Para-Wing Glider (Angled -14deg sleek delta speed wing + glowing visor pod)
    if (style === 'wing-glider') {
      return (
        <>
          <defs>
            <linearGradient id={`wg-grad-${uid}`} x1="10" y1="12" x2="90" y2="88" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={meta.gradA} />
              <stop offset="100%" stopColor={meta.gradB} />
            </linearGradient>
          </defs>
          <g transform="rotate(-14 50 52)">
            {/* Dual contrail speed arcs */}
            <path d="M16 20C22 12 32 8 42 7" stroke={meta.gradA} strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.55" />
            <path d="M84 20C78 12 68 8 58 7" stroke={meta.gradB} strokeWidth="2" strokeLinecap="round" fill="none" opacity="0.55" />
            {/* Sleek delta para-wing */}
            <path d="M10 35Q50 8 90 35Q72 30 50 37Q28 30 10 35Z" fill={`url(#wg-grad-${uid})`} />
            <path d="M28 24L38 34M72 24L62 34" stroke="#0f172a" strokeWidth="1.6" opacity="0.45" />
            {/* Suspension V-struts */}
            <line x1="28" y1="33" x2="40" y2="55" stroke="#94a3b8" strokeWidth="1.8" opacity="0.8" />
            <line x1="72" y1="33" x2="60" y2="55" stroke="#94a3b8" strokeWidth="1.8" opacity="0.8" />
            {/* Glowing rounded pod orb */}
            <circle cx="50" cy="66" r="21" fill="#0f172a" stroke={`url(#wg-grad-${uid})`} strokeWidth="3.2" />
            <rect x="34" y="57" width="32" height="16" rx="8" fill="#020617" stroke={meta.ringColor} strokeOpacity="0.5" strokeWidth="1.2" />
            {state === 'idle' && (
              <g className="chute-orb-blink" style={{ transformOrigin: '50px 65px' }}>
                <circle cx="43" cy="65" r="3.2" fill={meta.gradA} />
                <circle cx="57" cy="65" r="3.2" fill={meta.gradA} />
              </g>
            )}
            {state === 'listening' && (
              <g>
                <rect x="40" y="62" width="3" height="6" rx="1.5" fill={meta.gradA} className="chute-eq-1" />
                <rect x="45.5" y="60" width="3" height="10" rx="1.5" fill="#fff" className="chute-eq-2" />
                <rect x="51" y="60" width="3" height="10" rx="1.5" fill={meta.gradA} className="chute-eq-3" />
                <rect x="56.5" y="62" width="3" height="6" rx="1.5" fill="#fff" className="chute-eq-1" />
              </g>
            )}
            {state === 'thinking' && (
              <g>
                <circle cx="41" cy="65" r="2.6" fill={meta.gradA} className="chute-eq-1" />
                <circle cx="50" cy="65" r="2.6" fill="#fff" className="chute-eq-2" />
                <circle cx="59" cy="65" r="2.6" fill={meta.gradA} className="chute-eq-3" />
              </g>
            )}
            {state === 'acting' && (
              <g>
                <path d="M39 62L46 65L39 68" stroke="#34d399" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
                <path d="M61 62L54 65L61 68" stroke="#34d399" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              </g>
            )}
            {state === 'question' && (
              <text x="50" y="70" textAnchor="middle" fill="#fbbf24" fontSize="15" fontWeight="900">
                ?
              </text>
            )}
          </g>
        </>
      );
    }

    // 2. Plasma Core (Dual gyroscopic energy core)
    if (style === 'plasma-core') {
      return (
        <>
          <defs>
            <radialGradient id={`c-grad-${uid}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={meta.gradA} stopOpacity="0.92" />
              <stop offset="65%" stopColor={meta.gradB} stopOpacity="0.35" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0.96" />
            </radialGradient>
          </defs>
          <circle cx="50" cy="50" r="35" fill={`url(#c-grad-${uid})`} stroke={meta.ringColor} strokeWidth="2" strokeOpacity="0.7" />
          <g className={state === 'acting' ? 'chute-orb-spin-fast' : 'chute-orb-spin-slow'}>
            <ellipse cx="50" cy="50" rx="42" ry="18" fill="none" stroke={meta.gradA} strokeWidth="2.4" opacity="0.88" />
          </g>
          <g className="chute-orb-spin-rev">
            <ellipse cx="50" cy="50" rx="18" ry="42" fill="none" stroke={meta.gradB} strokeWidth="2.2" strokeDasharray="16 8" opacity="0.88" />
          </g>
          {state === 'listening' ? (
            <g>
              <rect x="37" y="44" width="4" height="12" rx="2" fill="#fff" className="chute-eq-1" />
              <rect x="44" y="39" width="4" height="22" rx="2" fill={meta.gradA} className="chute-eq-2" />
              <rect x="52" y="39" width="4" height="22" rx="2" fill="#fff" className="chute-eq-3" />
              <rect x="59" y="44" width="4" height="12" rx="2" fill={meta.gradA} className="chute-eq-1" />
            </g>
          ) : state === 'question' ? (
            <text x="50" y="59" textAnchor="middle" fill="#fef3c7" fontSize="26" fontWeight="900">
              ?
            </text>
          ) : (
            <circle cx="50" cy="50" r="14" fill={meta.gradA} opacity="0.92" className={state === 'thinking' || state === 'acting' ? 'chute-orb-morph' : ''} />
          )}
          <ellipse cx="38" cy="30" rx="11" ry="5" transform="rotate(-28 38 30)" fill="#fff" opacity="0.22" />
        </>
      );
    }

    // 3. Retro Pixel Bot (8-bit CRT bot with bobbing antenna)
    if (style === 'pixel-bot') {
      return (
        <>
          <defs>
            <linearGradient id={`b-grad-${uid}`} x1="16" y1="16" x2="84" y2="84" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor={meta.gradA} />
              <stop offset="100%" stopColor={meta.gradB} />
            </linearGradient>
          </defs>
          {/* Antenna */}
          <line x1="50" y1="14" x2="50" y2="26" stroke={meta.ringColor} strokeWidth="3" strokeLinecap="round" />
          <circle cx="50" cy="12" r="5" fill={meta.gradA} />
          {/* Rounded CRT Cube Body */}
          <rect x="20" y="26" width="60" height="54" rx="14" fill="#0f172a" stroke={`url(#b-grad-${uid})`} strokeWidth="3.5" />
          <rect x="27" y="33" width="46" height="36" rx="8" fill="#020617" />
          {state === 'idle' && (
            <g className="chute-orb-blink" style={{ transformOrigin: '50px 49px' }}>
              <rect x="35" y="43" width="8" height="8" rx="1.5" fill={meta.gradA} />
              <rect x="57" y="43" width="8" height="8" rx="1.5" fill={meta.gradA} />
              <rect x="43" y="57" width="14" height="3.5" rx="1" fill="#e2e8f0" />
            </g>
          )}
          {state === 'listening' && (
            <g>
              <rect x="34" y="44" width="5" height="14" rx="1" fill={meta.gradA} className="chute-eq-1" />
              <rect x="42" y="40" width="5" height="22" rx="1" fill="#fff" className="chute-eq-2" />
              <rect x="53" y="40" width="5" height="22" rx="1" fill="#fff" className="chute-eq-3" />
              <rect x="61" y="44" width="5" height="14" rx="1" fill={meta.gradA} className="chute-eq-1" />
            </g>
          )}
          {state === 'thinking' && (
            <g>
              <rect x="34" y="47" width="7" height="7" rx="1" fill={meta.gradA} className="chute-eq-1" />
              <rect x="46.5" y="47" width="7" height="7" rx="1" fill="#fff" className="chute-eq-2" />
              <rect x="59" y="47" width="7" height="7" rx="1" fill={meta.gradA} className="chute-eq-3" />
            </g>
          )}
          {state === 'acting' && (
            <g>
              <path d="M35 43L43 49L35 55" stroke={meta.gradA} strokeWidth="3.2" strokeLinecap="square" fill="none" />
              <path d="M65 43L57 49L65 55" stroke={meta.gradA} strokeWidth="3.2" strokeLinecap="square" fill="none" />
              <rect x="41" y="59" width="18" height="3.5" fill="#34d399" />
            </g>
          )}
          {state === 'question' && (
            <text x="50" y="59" textAnchor="middle" fill="#fbbf24" fontSize="24" fontWeight="900" fontFamily="monospace">
              ?
            </text>
          )}
        </>
      );
    }

    // 4. Cyber Neko (Cute neon cyber-cat orb with pointed ears)
    if (style === 'cyber-cat') {
      return (
        <>
          <defs>
            <radialGradient id={`k-grad-${uid}`} cx="35%" cy="30%" r="72%">
              <stop offset="0%" stopColor={meta.gradA} />
              <stop offset="60%" stopColor={meta.gradB} />
              <stop offset="100%" stopColor={meta.gradC} />
            </radialGradient>
          </defs>
          {/* Cat Ears */}
          <path d="M24 44L20 18L44 30Z" fill={`url(#k-grad-${uid})`} stroke="#fff" strokeOpacity="0.3" strokeWidth="1.5" />
          <path d="M76 44L80 18L56 30Z" fill={`url(#k-grad-${uid})`} stroke="#fff" strokeOpacity="0.3" strokeWidth="1.5" />
          <path d="M26 38L24 24L37 31Z" fill="#0f172a" opacity="0.55" />
          <path d="M74 38L76 24L63 31Z" fill="#0f172a" opacity="0.55" />
          {/* Head sphere */}
          <circle cx="50" cy="54" r="32" fill={`url(#k-grad-${uid})`} stroke="#fff" strokeOpacity="0.25" strokeWidth="1.8" />
          {/* Whiskers */}
          <g stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity="0.5">
            <line x1="16" y1="54" x2="26" y2="55" />
            <line x1="17" y1="61" x2="26" y2="59" />
            <line x1="84" y1="54" x2="74" y2="55" />
            <line x1="83" y1="61" x2="74" y2="59" />
          </g>
          {state === 'idle' && (
            <g className="chute-orb-blink" style={{ transformOrigin: '50px 52px' }}>
              <ellipse cx="39" cy="52" rx="4.5" ry="5.5" fill="#fff" />
              <ellipse cx="61" cy="52" rx="4.5" ry="5.5" fill="#fff" />
              <circle cx="39.8" cy="51.5" r="2.2" fill="#0f172a" />
              <circle cx="61.8" cy="51.5" r="2.2" fill="#0f172a" />
              <path d="M44 62Q47 65 50 61Q53 65 56 62" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            </g>
          )}
          {state === 'listening' && (
            <g>
              <circle cx="39" cy="50" r="5.2" fill="#fff" />
              <circle cx="61" cy="50" r="5.2" fill="#fff" />
              <circle cx="39" cy="50" r="2.2" fill="#0f172a" />
              <circle cx="61" cy="50" r="2.2" fill="#0f172a" />
              <rect x="43" y="60" width="3" height="8" rx="1.5" fill="#fff" className="chute-eq-1" />
              <rect x="48.5" y="58" width="3" height="12" rx="1.5" fill="#fff" className="chute-eq-2" />
              <rect x="54" y="60" width="3" height="8" rx="1.5" fill="#fff" className="chute-eq-3" />
            </g>
          )}
          {state === 'thinking' && (
            <g>
              <path d="M34 52Q39 48 44 52" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
              <path d="M56 52Q61 48 66 52" stroke="#fff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
              <circle cx="50" cy="63" r="3" fill="#fff" />
            </g>
          )}
          {state === 'acting' && (
            <g>
              <path d="M34 48L44 52L34 56" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <path d="M66 48L56 52L66 56" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
              <path d="M43 62Q50 68 57 62" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" fill="none" />
            </g>
          )}
          {state === 'question' && (
            <g>
              <circle cx="39" cy="51" r="5" fill="#fff" />
              <circle cx="61" cy="51" r="5" fill="#fff" />
              <circle cx="39" cy="51" r="2.2" fill="#0f172a" />
              <circle cx="61" cy="51" r="2.2" fill="#0f172a" />
              <circle cx="50" cy="64" r="3.4" fill="#fef3c7" />
              <g transform="translate(78,24)">
                <circle r="10.5" fill="#f59e0b" stroke="#0f172a" strokeWidth="2.2" />
                <text y="4" textAnchor="middle" fill="#0f172a" fontSize="13" fontWeight="900">?</text>
              </g>
            </g>
          )}
        </>
      );
    }

    // 5. Liquid Aurora (Zen minimal breathing droplet)
    if (style === 'zen-drop') {
      return (
        <>
          <defs>
            <radialGradient id={`z-grad-${uid}`} cx="38%" cy="32%" r="68%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.85" />
              <stop offset="30%" stopColor={meta.gradA} />
              <stop offset="85%" stopColor={meta.gradB} />
              <stop offset="100%" stopColor={meta.gradC} />
            </radialGradient>
          </defs>
          <circle cx="50" cy="50" r="42" fill="none" stroke={meta.ringColor} strokeWidth="1.5" opacity="0.35" />
          <circle cx="50" cy="50" r="35" fill="none" stroke={meta.ringColor} strokeWidth="1.8" opacity="0.6" className={spinCls} strokeDasharray={state === 'thinking' ? '10 10' : 'none'} />
          <path
            d="M50 18C64 36 74 47 74 58C74 71.2 63.2 82 50 82C36.8 82 26 71.2 26 58C26 47 36 36 50 18Z"
            fill={`url(#z-grad-${uid})`}
            stroke="#ffffff"
            strokeOpacity="0.35"
            strokeWidth="1.5"
          />
          {state === 'question' && (
            <text x="50" y="66" textAnchor="middle" fill="#0f172a" fontSize="22" fontWeight="900">
              ?
            </text>
          )}
          {state === 'listening' && (
            <g>
              <rect x="41" y="54" width="3" height="10" rx="1.5" fill="#0f172a" className="chute-eq-1" />
              <rect x="48.5" y="50" width="3" height="16" rx="1.5" fill="#0f172a" className="chute-eq-2" />
              <rect x="56" y="54" width="3" height="10" rx="1.5" fill="#0f172a" className="chute-eq-3" />
            </g>
          )}
        </>
      );
    }

    // 6. Astro Buddy (Glossy cartoon sphere with expressive eyes)
    return (
      <>
        <defs>
          <radialGradient id={`a-body-${uid}`} cx="35%" cy="28%" r="70%">
            <stop offset="0%" stopColor={meta.gradA} />
            <stop offset="58%" stopColor={meta.gradB} />
            <stop offset="100%" stopColor={meta.gradC} />
          </radialGradient>
        </defs>
        <g className={spinCls}>
          <circle
            cx="50"
            cy="50"
            r="43"
            fill="none"
            stroke={meta.ringColor}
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
        <circle cx="50" cy="50" r="34" fill={`url(#a-body-${uid})`} stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.5" />
        <ellipse cx="38" cy="33" rx="12" ry="6.5" transform="rotate(-24 38 33)" fill="#ffffff" opacity="0.26" />
        {state === 'idle' && (
          <g className="chute-orb-blink" style={{ transformOrigin: '50px 49px' }}>
            <ellipse cx="40" cy="49" rx="4.2" ry="5.5" fill="#f8fafc" />
            <ellipse cx="60" cy="49" rx="4.2" ry="5.5" fill="#f8fafc" />
            <circle cx="41.2" cy="47.5" r="1.6" fill="#0f172a" />
            <circle cx="61.2" cy="47.5" r="1.6" fill="#0f172a" />
            <path d="M43 60Q50 65.5 57 60" stroke="#f8fafc" strokeWidth="2.6" strokeLinecap="round" fill="none" />
          </g>
        )}
        {state === 'listening' && (
          <g>
            <circle cx="40" cy="47" r="5.5" fill="#ffffff" />
            <circle cx="60" cy="47" r="5.5" fill="#ffffff" />
            <circle cx="40" cy="47" r="2.3" fill="#0f172a" />
            <circle cx="60" cy="47" r="2.3" fill="#0f172a" />
            <rect x="41" y="57" width="3" height="7" rx="1.5" fill="#fff" className="chute-eq-1" />
            <rect x="46" y="55" width="3" height="11" rx="1.5" fill="#fff" className="chute-eq-2" />
            <rect x="51" y="55" width="3" height="11" rx="1.5" fill="#fff" className="chute-eq-3" />
            <rect x="56" y="57" width="3" height="7" rx="1.5" fill="#fff" className="chute-eq-1" />
          </g>
        )}
        {state === 'thinking' && (
          <g>
            <ellipse cx="40" cy="48" rx="4.5" ry="5" fill="#f8fafc" />
            <ellipse cx="60" cy="48" rx="4.5" ry="5" fill="#f8fafc" />
            <circle cx="42" cy="45.5" r="2" fill="#0f172a" />
            <circle cx="62" cy="45.5" r="2" fill="#0f172a" />
            <path d="M43 61Q47 58.5 50 61T57 61" stroke="#f8fafc" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          </g>
        )}
        {state === 'acting' && (
          <g>
            <path d="M35 45L45 48L35 51" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M65 45L55 48L65 51" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M42 58.5Q50 66 58 58.5" stroke="#ffffff" strokeWidth="2.8" strokeLinecap="round" fill="none" />
          </g>
        )}
        {state === 'question' && (
          <g>
            <path d="M35 41Q40 37 45 41" stroke="#fef3c7" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M55 39Q60 35 65 39" stroke="#fef3c7" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <circle cx="40" cy="48" r="5" fill="#ffffff" />
            <circle cx="60" cy="48" r="5" fill="#ffffff" />
            <circle cx="41" cy="47.5" r="2.2" fill="#0f172a" />
            <circle cx="61" cy="47.5" r="2.2" fill="#0f172a" />
            <circle cx="50" cy="61" r="3.4" fill="#fef3c7" />
            <g transform="translate(75, 19)">
              <circle r="11" fill="#f59e0b" stroke="#0f172a" strokeWidth="2.4" />
              <text y="4.5" textAnchor="middle" fill="#0f172a" fontSize="13" fontWeight="900">?</text>
            </g>
          </g>
        )}
      </>
    );
  };

  if (preview) {
    return (
      <div data-rest={rest} className="relative w-14 h-14 flex items-center justify-center">
        <svg
          viewBox="0 0 100 100"
          className={`w-12 h-12 ${floatCls}`}
          style={{ filter: `drop-shadow(0 4px 10px ${meta.glow})` }}
        >
          {renderSvgBody()}
        </svg>
      </div>
    );
  }

  return (
    <button
      data-rest={rest}
      type="button"
      onClick={onClick}
      data-asleep={asleep || undefined}
      title={`${meta.label} ${hint}`}
      aria-label={`Chute Orb (${meta.label}): ${hint}`}
      className="no-drag group relative w-[86px] h-[86px] flex items-center justify-center focus-visible:outline-2 focus-visible:outline-sky-300 rounded-full cursor-pointer select-none"
    >
      {(state === 'listening' || state === 'question') && (
        <span
          className="absolute inset-2 rounded-full border-2 chute-orb-sonar"
          style={{ borderColor: meta.ringColor }}
        />
      )}

      <svg
        viewBox="0 0 100 100"
        className={`w-[80px] h-[80px] transition-transform duration-300 group-hover:scale-105 ${floatCls}`}
        style={{ filter: `drop-shadow(0 8px 18px ${meta.glow})` }}
      >
        {asleep ? <g opacity="0.55">{renderSvgBody()}</g> : renderSvgBody()}
        {asleep && (
          <g fill="none" stroke="#e2e8f0" strokeLinecap="round" strokeLinejoin="round" strokeWidth="4">
            <path d="M68 24h11l-11 13h11" />
            <path d="M84 10h7l-7 8h7" strokeWidth="3" />
          </g>
        )}
        {state !== 'question' && (
          <circle
            cx="80"
            cy="80"
            r={god ? 10 : 6}
            fill={dryRun ? '#fbbf24' : god ? '#f43f5e' : '#34d399'}
            stroke="#020617"
            strokeWidth="2.4"
          />
        )}
      </svg>
    </button>
  );
};
