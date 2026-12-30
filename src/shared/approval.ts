/** Answers the approval card sends back; anything else the user says is treated as a correction. */
export const APPROVE = '__approve__';
/** Yes, and from now on also without asking, for this recipient in this automation. */
export const ALWAYS_HERE = 'Always in this automation';
/** Answers to a question about a permission. */
export const THIS_TASK = 'Only this task';
export const ALWAYS = 'Always';
export const NEVER = 'Never';
export const CANCEL = '__cancel__';
export const SIGN_IN_ANSWER = { yes: 'yes', always: 'always', ready: 'ready', myself: 'myself', changed: 'changed' } as const;
export const EDIT_PREFIX = '__edit__:';

export type ApprovalReply = { kind: 'approve' } | { kind: 'cancel' } | { kind: 'edit'; text: string } | { kind: 'other'; text: string };

/** Understands both the buttons and a spoken or typed yes or no. */
export function readApproval(answer: string): ApprovalReply {
  const text = answer.trim();
  if (text === APPROVE || text === ALWAYS_HERE) return { kind: 'approve' };
  if (text === CANCEL) return { kind: 'cancel' };
  if (text.startsWith(EDIT_PREFIX)) return { kind: 'edit', text: text.slice(EDIT_PREFIX.length) };
  const bare = text.toLowerCase().replace(/[.!,]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(yes|yep|yeah|ok|okay|sure|go ahead|do it|send|send it|pay|delete|approve|confirm|ja|ja hoor|doe maar|prima|akkoord)( please| graag)?$/.test(bare)) return { kind: 'approve' };
  if (/^(no|nope|cancel|stop|don't|do not|don't send|don't pay|keep it|not now|nee|niet doen|annuleer|annuleren)( thanks| bedankt)?$/.test(bare)) return { kind: 'cancel' };
  return { kind: 'other', text };
}
