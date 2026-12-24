import React, { useEffect, useState } from 'react';
import { OverlayState } from '../../shared/types';

const INITIAL_OVERLAY: OverlayState = {
  active: false,
  mode: 'hybrid',
  status: 'idle',
  cursor: { visible: false, x: 0, y: 0, clicking: false },
  annotations: [],
  caption: undefined,
};

const MODE_RING_COLOR = {
  hybrid: 'rgba(56, 189, 248, 0.55)',
  'live-stream': 'rgba(167, 139, 250, 0.55)',
  'fast-path': 'rgba(52, 211, 153, 0.55)',
};

const MODE_DOT_CLASS = {
  hybrid: 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.8)]',
  'live-stream': 'bg-violet-400 shadow-[0_0_10px_rgba(167,139,250,0.8)]',
  'fast-path': 'bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]',
};

export const OverlayApp: React.FC = () => {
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

  const ringColor = MODE_RING_COLOR[state.mode] || MODE_RING_COLOR.hybrid;
  const dotClass = MODE_DOT_CLASS[state.caption?.mode || state.mode] || MODE_DOT_CLASS.hybrid;

  return (
    <div className="fixed inset-0 pointer-events-none overflow-hidden">
      {/* Subtle Skydive-style live edge aura when Chute is actively watching/acting */}
      {state.active && (
        <div
          className="fixed inset-0 transition-opacity duration-300"
          style={{
            boxShadow: `inset 0 0 28px 2px ${ringColor}`,
          }}
        />
      )}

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
              y={Math.max(4, ann.bounds.y - 24)}
              width={Math.min(320, Math.max(88, ann.label.length * 7.2 + 16))}
              height={20}
              rx={6}
              fill="#090b10e6"
              stroke={ann.color}
              strokeWidth={1}
            />
            <text
              x={ann.bounds.x + 8}
              y={Math.max(18, ann.bounds.y - 10)}
              fill="#f8fafc"
              fontSize="11"
              fontFamily="Inter, Segoe UI, sans-serif"
              fontWeight="600"
            >
              {ann.label}
            </text>
          </g>
        ))}
      </svg>

      {/* Stylish Minimalist Live Captions Pill (Bottom-Center) */}
      {state.caption?.visible && (
        <div
          aria-live="polite"
          className={`fixed bottom-12 left-1/2 -translate-x-1/2 max-w-[760px] w-auto px-4 transition-all duration-500 ease-out ${
            captionFaded ? 'opacity-0 translate-y-3' : 'opacity-100 translate-y-0'
          }`}
        >
          <div className="rounded-2xl bg-slate-950/90 backdrop-blur-2xl border border-white/10 shadow-[0_14px_45px_rgba(0,0,0,0.65)] px-5 py-3.5">
            <div className="flex items-center gap-2 mb-1">
              <span className={`w-2 h-2 rounded-full ${dotClass}`} />
              <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                {state.caption.speaker === 'user' ? 'You' : 'Chute Live Caption'}
              </span>
              {state.caption.subtitle && (
                <span className="text-[10px] font-mono text-slate-500 ml-auto">
                  {state.caption.subtitle}
                </span>
              )}
            </div>
            <p className="text-[15px] leading-relaxed font-medium text-slate-50 tracking-[-0.01em]">
              {state.caption.text}
            </p>
          </div>
        </div>
      )}

      {/* Animated Chute AI Cursor */}
      {state.cursor.visible && (
        <div
          className="fixed top-0 left-0 transition-transform duration-150 ease-out"
          style={{
            transform: `translate3d(${state.cursor.x}px, ${state.cursor.y}px, 0)`,
          }}
        >
          {state.cursor.clicking && (
            <div
              className="absolute w-10 h-10 rounded-full border-2 animate-cursor-ripple"
              style={{ borderColor: ringColor }}
            />
          )}
          <svg width="26" height="26" viewBox="0 0 24 24" className="drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)]">
            <path
              d="M4 3L19 12L12 13.8L9.2 20.5L4 3Z"
              fill="#38bdf8"
              stroke="#0f172a"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
          <div className="ml-4 -mt-1 px-2 py-0.5 rounded-full bg-slate-950/90 border border-sky-400/60 text-[10px] font-semibold text-sky-200 whitespace-nowrap shadow">
            Chute{state.cursor.label ? ` · ${state.cursor.label}` : ''}
          </div>
        </div>
      )}
    </div>
  );
};
