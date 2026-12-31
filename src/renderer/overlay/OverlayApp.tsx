import React, { useEffect, useState } from 'react';
import { Card } from '../../shared/automation';
import { OverlayState } from '../../shared/types';
import { useSecondsLeft } from '../hud/useSecondsLeft';

const INITIAL_OVERLAY: OverlayState = {
  active: false,
  mode: 'hybrid',
  status: 'idle',
  cursor: { visible: false, x: 0, y: 0, clicking: false },
  annotations: [],
  caption: undefined,
};

/** Large and in the middle, so nobody misses that the computer is about to switch off. */
const Countdown: React.FC<{ card: Extract<Card, { endsAt: number }> }> = ({ card }) => {
  const seconds = useSecondsLeft(card.endsAt);
  return (
    <div aria-hidden="true" className="fixed inset-0 grid place-items-center bg-slate-950/60">
      <div className="text-center text-slate-50">
        <p className="text-[140px] font-medium leading-none tabular-nums">{seconds}</p>
        <p className="pt-4 text-2xl">{card.text}</p>
        <p className="pt-1 text-lg text-slate-300">Move the mouse or press a key to stop it</p>
      </div>
    </div>
  );
};

export const OverlayApp: React.FC = () => {
  const [countdown, setCountdown] = useState<Extract<Card, { endsAt: number }>>();
  useEffect(
    () => window.chute?.onAutomationsChanged?.((s) => setCountdown(s.cards.find((c): c is Extract<Card, { endsAt: number }> => c.kind === 'power'))),
    [],
  );
  const [state, setState] = useState<OverlayState>(INITIAL_OVERLAY);
  const [captionFaded, setCaptionFaded] = useState(false);

  useEffect(() => {
    const unsub = window.chute?.onOverlayUpdate((next) => {
      setState(next);
      setCaptionFaded(false);
    });
    return () => unsub?.();
  }, []);

  // Auto-fade live caption gracefully after 14 seconds of stillness
  useEffect(() => {
    if (!state.caption?.visible) return;
    setCaptionFaded(false);
    const timer = setTimeout(() => setCaptionFaded(true), 14000);
    return () => clearTimeout(timer);
  }, [state.caption?.id, state.caption?.visible]);

  // Highlights may stay on screen as the answer; the glow only says that Chute is at work.
  const working = state.active && (state.status === 'thinking' || state.status === 'acting');
  const { cursor } = state;

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden">
      <div
        className="chute-aura"
        data-visible={working && (state.control === 'controlling' || state.control === 'warned')}
        data-control={state.control}
        data-indicator={state.controlIndicator ?? 'clear'}
      />
      {working && state.control === 'controlling' && state.controlIndicator !== 'subtle' && (
        <div aria-live="polite" className="fixed top-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-950/90 px-4 py-1.5 text-sm font-medium text-slate-50 shadow-[0_4px_16px_rgb(10_15_25/0.45)]">
          Chute is controlling this PC · Esc stops
        </div>
      )}
      {working && state.control === 'warned' && (
        <div aria-live="assertive" className="fixed top-3 left-1/2 -translate-x-1/2 rounded-2xl bg-amber-400 px-5 py-2.5 text-center text-slate-950 shadow-[0_4px_16px_rgb(10_15_25/0.45)]">
          <p className="text-base font-semibold">I’m working — leave me alone, or take back control</p>
          <p className="text-sm">Chute keeps working. Use “Take back control” in the Chute bar to pause it · Esc stops</p>
        </div>
      )}
      {state.control === 'user-control' && (
        <div aria-live="assertive" className="fixed top-3 left-1/2 -translate-x-1/2 rounded-2xl bg-amber-400 px-5 py-2.5 text-center text-slate-950 shadow-[0_4px_16px_rgb(10_15_25/0.45)]">
          <p className="text-base font-semibold">You have control — Chute paused anything that would interfere</p>
          <p className="text-sm">In the Chute bar: “Give Chute back control”, or let it work in the background on things that won’t interfere with you.</p>
        </div>
      )}
      {state.control === 'background' && (
        <div aria-live="polite" className="fixed top-3 left-1/2 -translate-x-1/2 rounded-full bg-slate-950/90 px-4 py-1.5 text-sm font-medium text-slate-50 shadow-[0_4px_16px_rgb(10_15_25/0.45)]">
          You have control — Chute is working in the background only
        </div>
      )}
      {countdown && <Countdown key={countdown.id} card={countdown} />}

      {/* SVG Annotations / Element Highlight Boxes */}
      <svg className="fixed inset-0 w-full h-full">
        {state.annotations.map((ann) => (
          <g key={ann.id}>
            <rect
              x={ann.bounds.x}
              y={ann.bounds.y}
              width={ann.bounds.width}
              height={ann.bounds.height}
              rx={8}
              fill={`${ann.color}1f`}
              stroke={ann.color}
              strokeWidth={2}
            />
            <rect
              x={ann.bounds.x}
              y={Math.max(4, ann.bounds.y - 32)}
              width={Math.min(380, Math.max(88, ann.label.length * 8.4 + 24))}
              height={28}
              rx={10}
              fill="#16181d"
            />
            <text
              x={ann.bounds.x + 12}
              y={Math.max(23, ann.bounds.y - 13)}
              fill="#f4f5f7"
              fontSize="15"
              fontWeight="500"
            >
              {ann.label}
            </text>
          </g>
        ))}
      </svg>

      {/* What was said, for when only the orb is there */}
      {state.caption?.visible && (
        <div
          aria-live="polite"
          className={`fixed bottom-12 left-1/2 -translate-x-1/2 max-w-[760px] w-auto px-4 transition-all duration-500 ease-out ${
            captionFaded ? 'opacity-0 translate-y-3' : 'opacity-100 translate-y-0'
          }`}
        >
          <div className="rounded-[28px] bg-slate-950 px-7 py-5 shadow-[0_6px_20px_rgb(10_15_25/0.42)]">
            <div className="mb-1 flex items-center gap-6 text-sm text-slate-400">
              <span>
                {state.caption.speaker === 'user' ? 'You' : 'Chute'}
              </span>
              {state.caption.subtitle && (
                <span className="ml-auto">
                  {state.caption.subtitle}
                </span>
              )}
            </div>
            <p className="text-lg leading-relaxed text-slate-50">
              {state.caption.text}
            </p>
          </div>
        </div>
      )}

      {/* The tip of the arrow is at the origin, so it points at exactly the pixel that gets clicked. */}
      <div className="chute-cursor" data-visible={cursor.visible} style={{ transform: `translate3d(${cursor.x}px, ${cursor.y}px, 0)` }}>
        {cursor.visible && cursor.clicking && <span key={`${cursor.x},${cursor.y}`} className="chute-cursor-ripple" />}
        <svg width="34" height="36" viewBox="0 0 34 36" aria-hidden="true">
          <defs>
            <linearGradient id="chute-cursor-fill" x1="4" y1="2" x2="22" y2="30" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#7ea2ff" />
              <stop offset="1" stopColor="#1f5eff" />
            </linearGradient>
          </defs>
          <path
            d="M2 4.2C1.4 2.6 2.9 1.2 4.4 1.9L27.6 12.6C29.4 13.4 29.2 16 27.3 16.5L17.6 19.1C17 19.3 16.5 19.7 16.2 20.3L11.8 29.2C10.9 31 8.3 30.8 7.7 28.9Z"
            fill="url(#chute-cursor-fill)"
            stroke="#f4f5f7"
            strokeWidth="2.25"
            strokeLinejoin="round"
          />
        </svg>
        {cursor.label && <span className="chute-cursor-label">{cursor.label}</span>}
      </div>
    </div>
  );
};
