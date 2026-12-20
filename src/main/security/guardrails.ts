import { ComputerAction } from '../../shared/types';

export interface GuardrailDecision {
  allowed: boolean;
  reason?: string;
}

const DANGEROUS_TEXT_PATTERNS: RegExp[] = [
  /\brm\s+-rf\b/i,
  /\bdel\s+\/f\s+\/s\b/i,
  /\bformat\s+[a-z]:/i,
  /\bshutdown\b/i,
  /\bmkfs\b/i,
  /\bdd\s+if=/i,
  /Remove-Item\s+.*-Recurse\s+.*-Force/i,
];

const DANGEROUS_HOTKEYS = new Set([
  'alt+f4',
  'ctrl+alt+delete',
  'meta+q',
  'cmd+q',
]);

export function evaluateGuardrail(
  action: ComputerAction,
  enabled: boolean,
): GuardrailDecision {
  if (!enabled) return { allowed: true };

  if (action.type === 'type') {
    for (const pattern of DANGEROUS_TEXT_PATTERNS) {
      if (pattern.test(action.text)) {
        return {
          allowed: false,
          reason: `Blocked potentially destructive command text matching ${pattern.source}`,
        };
      }
    }
  }

  if (action.type === 'hotkey') {
    const combo = action.keys.map((k) => k.toLowerCase().trim()).join('+');
    if (DANGEROUS_HOTKEYS.has(combo)) {
      return {
        allowed: false,
        reason: `Blocked high-impact system shortcut (${combo}) while Guardrails are enabled`,
      };
    }
  }

  return { allowed: true };
}
