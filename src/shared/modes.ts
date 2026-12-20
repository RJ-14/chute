import { ExecutionModeId, ModeDefinition } from './types';

export const EXECUTION_MODES: Record<ExecutionModeId, ModeDefinition> = {
  hybrid: {
    id: 'hybrid',
    name: 'Hybrid Turbo',
    shortName: 'Hybrid',
    tagline: 'A11y fast-path + adaptive live vision',
    description:
      'Speculatively inspects the OS accessibility tree (<20ms) for exact element targets while streaming adaptive screen frames only when visual context is needed.',
    usesVideoStream: true,
    usesAccessibilityTree: true,
    usesAudioStream: true,
    targetFps: 2,
    estimatedTtfaMs: 180,
    shortcut: 'Ctrl+Shift+1',
  },
  'live-stream': {
    id: 'live-stream',
    name: 'Live Stream (Skydive)',
    shortName: 'Live Stream',
    tagline: 'Continuous video + raw audio barge-in',
    description:
      'Streams continuous desktop video frames and raw audio to a multimodal realtime model with live voice interruption, coordinate clicking, and screen annotations.',
    usesVideoStream: true,
    usesAccessibilityTree: false,
    usesAudioStream: true,
    targetFps: 4,
    estimatedTtfaMs: 320,
    shortcut: 'Ctrl+Shift+2',
  },
  'fast-path': {
    id: 'fast-path',
    name: 'Fast-Path (A11y)',
    shortName: 'Fast-Path',
    tagline: 'Zero-video OS tree + instant commands',
    description:
      'Skips video encoding entirely. Resolves clicks, typing, and shortcuts via structured OS UI trees and ultra-fast text/local tool calling.',
    usesVideoStream: false,
    usesAccessibilityTree: true,
    usesAudioStream: false,
    targetFps: 0,
    estimatedTtfaMs: 95,
    shortcut: 'Ctrl+Shift+3',
  },
};

export const MODE_ORDER: ExecutionModeId[] = ['hybrid', 'live-stream', 'fast-path'];

export function nextExecutionMode(current: ExecutionModeId): ExecutionModeId {
  const idx = MODE_ORDER.indexOf(current);
  return MODE_ORDER[(idx + 1) % MODE_ORDER.length];
}
