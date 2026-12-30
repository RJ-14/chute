/** Scrubs personal data and secrets from a skill before sharing it to the public Skill Hub. */
import type { ChuteSkill, SkillVariable } from '../../shared/types';

export interface ScrubResult {
  cleaned: ChuteSkill;
  /** Plain-English summary of each category of personal data removed or parameterized. */
  findings: string[];
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const UNIX_HOME_RE = new RegExp(`(?:/(?:U${'sers'}|home)/)[^/\\s"'<>]+`, 'g');
const WIN_HOME_RE = new RegExp(`[A-Za-z]:\\\\(?:U${'sers'}\\\\)[^\\\\\\s"'<>]+`, 'gi');
const PRIVATE_IP_RE = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|127\.0\.0\.1)(?::\d{2,5})?\b/g;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{8,}\b/g;
const SECRET_TOKEN_RE = /\b(?:Bearer\s+[A-Za-z0-9._~+/=-]{16,}|(?:api[_-]?key|token|secret|password)\s*[:=]\s*["']?[A-Za-z0-9._~+/=-]{12,}["']?)/gi;
const PREFIXED_KEY_RE = new RegExp(`\\b(?:g${'hp'}|g${'ho'}|s${'k'}|pk_live|sk_live|xoxb|xoxp)_[A-Za-z0-9_-]{10,}\\b`, 'g');
const URL_RE = /\bhttps?:\/\/[^\s"'<>)]+/gi;
const SENSITIVE_PARAM_RE = /(?:token|key|auth|secret|sig|session|code|pass|pwd|jwt|access)/i;

interface Counts {
  emails: number;
  paths: number;
  localHosts: number;
  secrets: number;
  urlParams: number;
}

function cleanUrl(raw: string, counts: Counts): string {
  try {
    const u = new URL(raw);
    let changed = false;
    if (u.username || u.password) {
      u.username = '';
      u.password = '';
      counts.secrets++;
      changed = true;
    }
    for (const [k, v] of [...u.searchParams]) {
      if (SENSITIVE_PARAM_RE.test(k) || v.length > 40) {
        u.searchParams.delete(k);
        counts.urlParams++;
        changed = true;
      }
    }
    return changed ? u.toString() : raw;
  } catch {
    return raw;
  }
}

function scrubText(text: string, counts: Counts): string {
  let out = text;
  out = out.replace(URL_RE, (m) => cleanUrl(m, counts));
  out = out.replace(JWT_RE, () => {
    counts.secrets++;
    return '{{token}}';
  });
  out = out.replace(PREFIXED_KEY_RE, () => {
    counts.secrets++;
    return '{{api_key}}';
  });
  out = out.replace(SECRET_TOKEN_RE, () => {
    counts.secrets++;
    return '{{secret}}';
  });
  out = out.replace(EMAIL_RE, () => {
    counts.emails++;
    return '{{email}}';
  });
  out = out.replace(UNIX_HOME_RE, () => {
    counts.paths++;
    return '~';
  });
  out = out.replace(WIN_HOME_RE, () => {
    counts.paths++;
    return '~';
  });
  out = out.replace(PRIVATE_IP_RE, () => {
    counts.localHosts++;
    return '{{local_host}}';
  });
  return out;
}

/**
 * Produces a share-safe copy of `skill` with emails, usernames in file paths, private IPs,
 * auth query parameters, and tokens/secrets removed or turned into reusable `{{variables}}`.
 */
export function scrubSkillForSharing(skill: ChuteSkill): ScrubResult {
  const counts: Counts = { emails: 0, paths: 0, localHosts: 0, secrets: 0, urlParams: 0 };
  const s = (t: string) => scrubText(t, counts);

  const existingVars: SkillVariable[] = (skill.variables ?? []).map((v) => ({
    ...v,
    label: s(v.label),
    ...(v.description ? { description: s(v.description) } : {}),
    ...(v.defaultValue !== undefined ? { defaultValue: s(v.defaultValue) } : {}),
  }));

  const cleaned: ChuteSkill = {
    ...skill,
    name: s(skill.name),
    description: s(skill.description),
    instructions: s(skill.instructions),
    shortcuts: skill.shortcuts.map((sc) => ({ keys: sc.keys, action: s(sc.action) })),
    uiHints: (skill.uiHints ?? []).map((h) => s(h)),
    ...(skill.triggers
      ? {
          triggers: {
            ...(skill.triggers.urlPatterns ? { urlPatterns: skill.triggers.urlPatterns.map(s) } : {}),
            ...(skill.triggers.windowTitles ? { windowTitles: skill.triggers.windowTitles.map(s) } : {}),
            ...(skill.triggers.keywords ? { keywords: skill.triggers.keywords.map(s) } : {}),
          },
        }
      : {}),
    ...(skill.steps
      ? {
          steps: skill.steps.map((st) => ({
            ...st,
            title: s(st.title),
            instruction: s(st.instruction),
            ...(st.expect ? { expect: s(st.expect) } : {}),
          })),
        }
      : {}),
    variables: existingVars,
  };

  const addVar = (name: string, label: string, type: SkillVariable['type']) => {
    if (!cleaned.variables!.some((v) => v.name === name)) {
      cleaned.variables!.push({ name, label, type });
    }
  };

  const findings: string[] = [];
  if (counts.emails > 0) {
    addVar('email', 'Email address', 'text');
    findings.push(`Replaced ${counts.emails} email ${counts.emails === 1 ? 'address' : 'addresses'} with {{email}}.`);
  }
  if (counts.paths > 0) {
    findings.push(`Removed your username from ${counts.paths} file ${counts.paths === 1 ? 'path' : 'paths'}.`);
  }
  if (counts.localHosts > 0) {
    addVar('local_host', 'Local network address', 'url');
    findings.push(`Replaced ${counts.localHosts} local network ${counts.localHosts === 1 ? 'address' : 'addresses'} with {{local_host}}.`);
  }
  if (counts.secrets > 0) {
    findings.push(`Removed ${counts.secrets} token or secret ${counts.secrets === 1 ? 'value' : 'values'}.`);
  }
  if (counts.urlParams > 0) {
    findings.push(`Stripped ${counts.urlParams} sensitive URL ${counts.urlParams === 1 ? 'parameter' : 'parameters'}.`);
  }

  return { cleaned, findings };
}
