import { ComputerAction } from '../../shared/types';

/**
 * Finds complete actions in an answer that is still being written, so the first click can happen while the
 * model is thinking up the third. Feed it the whole text so far; it remembers how far it got.
 */
export class PlanStream {
  private pos = 0;
  private started = false;
  private depth = 0;
  private inString = false;
  private escaped = false;
  private stringStart = 0;
  private lastString = '';
  private key = '';
  private inActions = false;
  private objectStart = -1;
  summary?: string;

  /** Returns the actions that became complete since the previous call. */
  read(text: string): ComputerAction[] {
    const found: ComputerAction[] = [];
    if (!this.started) {
      // Hidden reasoning may contain example JSON; only what follows it counts.
      const open = text.lastIndexOf('<think>');
      const close = text.lastIndexOf('</think>');
      if (open > close) return found;
      const start = /\{\s*"/g;
      start.lastIndex = close + 1;
      const m = start.exec(text);
      if (!m) return found;
      this.pos = m.index;
      this.started = true;
    }
    for (; this.pos < text.length; this.pos++) {
      const ch = text[this.pos];
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (ch === '\\') this.escaped = true;
        else if (ch === '"') {
          this.inString = false;
          if (this.depth === 1) this.closeString(text.slice(this.stringStart, this.pos + 1));
        }
        continue;
      }
      switch (ch) {
        case '"':
          this.inString = true;
          this.stringStart = this.pos;
          break;
        case ':':
          if (this.depth === 1) this.key = this.lastString;
          break;
        case ',':
          if (this.depth === 1) this.key = '';
          break;
        case '{':
        case '[':
          if (this.depth === 1 && ch === '[' && this.key === 'actions') this.inActions = true;
          else if (this.depth === 2 && ch === '{' && this.inActions) this.objectStart = this.pos;
          this.depth++;
          break;
        case '}':
        case ']':
          this.depth--;
          if (this.depth === 2 && this.objectStart >= 0) {
            try {
              const action = JSON.parse(text.slice(this.objectStart, this.pos + 1)) as ComputerAction;
              if (typeof action.type === 'string') found.push(action);
            } catch {
              // Not valid JSON: leave it to the parser of the finished answer.
            }
            this.objectStart = -1;
          }
          if (this.depth === 1) this.inActions = false;
          break;
        default:
      }
    }
    return found;
  }

  private closeString(raw: string): void {
    try {
      this.lastString = JSON.parse(raw) as string;
    } catch {
      this.lastString = '';
    }
    if (this.key === 'summary' && this.lastString) this.summary ??= this.lastString;
  }
}
