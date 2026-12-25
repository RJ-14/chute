import { A11ySnapshot, BoundingBox, ComputerAction } from '../../shared/types';
import { normalizeHotkey } from '../os/keys';

export type RiskKind = 'send' | 'publish' | 'pay' | 'delete';

export interface Risk {
  kind: RiskKind;
  question: string;
  /** The control or command it is about. */
  target?: string;
}

/** Labels that finish something others can see or that cannot be taken back, in the languages of common apps. */
const LABELS: Array<[RiskKind, RegExp]> = [
  ['pay', /^(pay|buy|purchase|place (your |my )?order|order now|complete (order|purchase|payment)|confirm (and pay|payment|purchase|order)|subscribe|betaal|betalen|nu (kopen|betalen|bestellen)|koop|kopen|bestelling plaatsen|bestellen|jetzt (kaufen|bezahlen)|kaufen|bezahlen|zahlungspflichtig bestellen|acheter|payer|comprar|pagar)\b/i],
  ['send', /^(send|verzend|verzenden|verstuur|versturen|senden|absenden|envoyer|enviar|invia)\b/i],
  ['publish', /^(post|publish|tweet|submit|share now|publiceer|publiceren|plaatsen|indienen|veröffentlichen|publier|publicar)\b/i],
  ['delete', /^(delete|remove|erase|empty (the )?(trash|bin|recycle bin)|move to (trash|bin)|discard|verwijder|verwijderen|wissen|prullenbak legen|löschen|entfernen|supprimer|eliminar|borrar)\b/i],
];

const PRESSABLE = new Set(['Button', 'MenuItem', 'SplitButton', 'Hyperlink']);
const CHAT_APP = /slack|whatsapp|telegram|discord|signal|messenger|teams|^messages$|berichten/i;
const CHAT_URL = /slack\.com|web\.whatsapp\.com|web\.telegram\.org|discord\.com|messenger\.com|teams\.(microsoft|live)\.com|messages\.google\.com/i;
const FILE_MANAGER = /^(finder|explorer|nautilus|org\.gnome\.nautilus|dolphin|thunar|nemo)(\.exe)?$/i;

const QUESTION: Record<RiskKind, (target?: string) => string> = {
  send: () => 'Send this?',
  publish: (t) => `Go ahead with “${t ?? 'Submit'}”?`,
  pay: (t) => `This spends money. Press “${t ?? 'Pay'}”?`,
  delete: (t) => `Go ahead with “${t ?? 'Delete'}”?`,
};

const risk = (kind: RiskKind, target?: string): Risk => ({ kind, question: QUESTION[kind](target), target });

export function riskOfLabel(label: string): RiskKind | undefined {
  const text = label.replace(/^[^\p{L}]+/u, '').trim();
  // Long names are content (a message about deleting something), not a button.
  if (!text || text.length > 40) return undefined;
  return LABELS.find(([, re]) => re.test(text))?.[0];
}

/** What, if anything, the user should confirm before this action happens. */
export function assessRisk(action: ComputerAction, screen?: A11ySnapshot): Risk | undefined {
  switch (action.type) {
    case 'click': {
      if (action.button === 'right') return undefined;
      const node =
        screen?.nodes.find((n) => n.id === action.elementId) ??
        // A click by coordinates: what is really there, whatever the model calls it.
        screen?.nodes
          .filter((n) => PRESSABLE.has(n.role) && contains(n.bounds, action.x, action.y))
          .sort((a, b) => a.bounds.width * a.bounds.height - b.bounds.width * b.bounds.height)[0];
      if (node && !PRESSABLE.has(node.role)) return undefined;
      // The control's own name counts too: the model may call a "Delete" button "Continue".
      for (const label of [node?.name, action.label]) {
        const kind = label ? riskOfLabel(label) : undefined;
        if (kind) return risk(kind, label?.trim());
      }
      return undefined;
    }
    case 'type':
      return action.pressEnter && inChat(screen) ? risk('send') : undefined;
    case 'hotkey': {
      const { modifiers, key } = normalizeHotkey(action.keys);
      const main = modifiers.includes('meta') || modifiers.includes('ctrl');
      if (key === 'return' && (main || (modifiers.length === 0 && inChat(screen)))) return risk('send');
      if ((key === 'backspace' || key === 'delete') && FILE_MANAGER.test(screen?.processName ?? '')) {
        if (main || modifiers.includes('shift') || key === 'delete') return risk('delete', 'Delete the selected files');
      }
      return undefined;
    }
    case 'mcp_call': {
      const words = action.toolName.replace(/([a-z])([A-Z])/g, '$1 $2').split(/[\s_.-]+/);
      const kind = words.map(riskOfLabel).find(Boolean);
      return kind ? risk(kind, action.toolName) : undefined;
    }
    default:
      return undefined;
  }
}

const contains = (b: BoundingBox, x: number, y: number) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;

export function inChat(screen?: A11ySnapshot): boolean {
  return CHAT_APP.test(screen?.processName ?? '') || CHAT_URL.test(screen?.activeUrl ?? '');
}
