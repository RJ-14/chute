import path from 'node:path';
import { A11ySnapshot, ComputerAction } from '../../shared/types';
import { Need, toolFeature } from '../../shared/permissions';
import { isBrowser } from '../../shared/rules';
import { normalizeHotkey } from '../os/keys';
import { isLocalHost } from '../network/addresses';
import { pathsIn } from './paths';

export interface Places {
  /** Where Chute saves its own documents. */
  documents: string;
  home: string;
  /** Text typed since the last Enter. */
  typed?: string;
  /** Where "open_file" would look for this. */
  resolve: (file: string) => string;
}

/** Where going into a folder changes what the next action is about, without another window. */
export const showsFolder = (s: Pick<A11ySnapshot, 'processName' | 'windowTitle' | 'folder'>): boolean => Boolean(s.folder) || FILE_MANAGER.test(s.processName);
const FILE_MANAGER = /^(finder|explorer|nautilus|org\.gnome\.nautilus|dolphin|thunar|nemo|pcmanfm)(\.exe)?$/i;
const TERMINAL = /^(windowsterminal|wt|openconsole|conhost|cmd|command prompt|powershell|powershell_ise|pwsh|windows powershell|terminal|iterm2?|warp|ghostty|kitty|alacritty|wezterm(-gui)?|hyper|tabby|mintty|konsole|gnome-terminal(-server)?|kgx|ptyxis|xterm|xfce4-terminal|tilix|terminator|putty)(\.exe)?$/i;
/** Windows' "Run" window starts programs too. */
const RUN_WINDOW = /^(run|uitvoeren|ausführen|exécuter|ejecutar|esegui)$/i;
const PHONE = /^(phone link|phoneexperiencehost|your phone|iphone mirroring|scrcpy|iphone-synchronisatie)(\.exe)?$/i;
const PRINT_WINDOW = /^(print|printing|afdrukken|drucken|imprimer|imprimir|stampa)\b/i;
const PRINT = /^(print|print now|afdrukken|drucken|imprimer|imprimir|stampa)$/i;
const CAMERA = /^(turn on|start|enable|open|schakel|zet) .{0,20}\b(camera|video|webcam)\b|^camera (aan|inschakelen|on)\b|^start (my |your )?video\b/i;
const CALL = /^(video call|start (a )?(video )?call|join (now|call|meeting)|videogesprek|videobellen|nu deelnemen|deelnemen aan (gesprek|vergadering))\b/i;
const MIC = /^(unmute|turn on (the )?mic(rophone)?|dempen opheffen|microfoon (aan|inschakelen))\b/i;
const OPEN_WINDOW = /^(open|openen|öffnen|ouvrir|abrir|apri|choose file|select file|file upload|bestand (uploaden|openen|kiezen)|upload(en)?|select folder|map selecteren)\b/i;
const SAVE_WINDOW = /^(save|save as|save file|opslaan|opslaan als|speichern|speichern unter|enregistrer|enregistrer sous|guardar|guardar como|salva|export|exporteren)\b/i;
const SAVES = /^(save|save as|save all|opslaan|opslaan als|speichern|enregistrer|guardar|salva)\b/i;
const CHANGES_FILES = /^(new folder|nieuwe map|rename|naam wijzigen|paste|plakken|move|move to|verplaatsen|copy to|kopiëren naar|delete|verwijderen|extract|uitpakken|replace|vervangen)\b/i;
const WRITING_TOOL = /(^|[_-])(create|update|write|add|set|move|rename|edit|insert|upload|delete|remove|put|append|patch|save|copy|mkdir)([_-]|$)/i;
const NAME_FIELD = /^(file name|filename|bestandsnaam|dateiname|nom du fichier|nombre|name|save as|address|adres|adresse|location|locatie|path|previous locations)\b/i;
const FULL_PATH = /^\s*(?:(?:address|adres|adresse|location|locatie|path):\s*)?((?:[a-z]:\\|\\\\[^\\]|\/(?!\/))[^\n<>|"]*)$/i;
/** Folders by the name the system shows, with the name they have on the disk. */
const KNOWN: Record<string, string> = {
  downloads: 'Downloads', documents: 'Documents', documenten: 'Documents', desktop: 'Desktop', bureaublad: 'Desktop', pictures: 'Pictures', afbeeldingen: 'Pictures',
  music: 'Music', muziek: 'Music', videos: 'Videos', "video's": 'Videos', movies: 'Movies', dokumente: 'Documents', bilder: 'Pictures',
};

export const isTerminal = (app: string, title = ''): boolean => TERMINAL.test(app) || (/^explorer(\.exe)?$/i.test(app) && RUN_WINDOW.test(title.trim()));
export const isPhone = (app: string): boolean => PHONE.test(app);

const file = (change: boolean, where: { path?: string; name?: string }, app?: string): Need => ({ kind: 'file', change, ...where, ...(!where.path && app && { app }) });
const feature = (id: string, name?: string): Need => ({ kind: 'feature', id, ...(name && { name }) });
const device = (id: string): Need => ({ kind: 'device', id });

/** The folder a window of the file manager, or a window to open or save, shows. */
const byName = (name: string, home: string): { path?: string; name?: string } => {
  const whole = name.match(FULL_PATH);
  if (whole) return { path: whole[1].trim() };
  const usual = KNOWN[name.trim().toLowerCase()];
  return usual ? { path: path.join(home, usual) } : name.trim() ? { name: name.trim() } : {};
};

export function folderOf(screen: A11ySnapshot, home: string): { path?: string; name?: string } {
  // Places such as "This PC" have no path but a code.
  if (screen.folder && !screen.folder.startsWith('::')) return byName(screen.folder, home);
  for (const n of screen.nodes) {
    if (n.role !== 'Edit' && n.role !== 'ComboBox' && n.role !== 'ToolBar' && n.role !== 'Pane') continue;
    for (const text of [n.value, n.name]) {
      const m = text?.match(FULL_PATH);
      if (m) return { path: m[1].trim() };
    }
  }
  const title = screen.windowTitle.replace(/\s+[-–—]\s+(file explorer|verkenner|explorer|finder|explorateur.*|dateien)$/i, '').replace(/\s+and \d+ more tabs?$/i, '').trim();
  return byName(title, home);
}

const labelOf = (action: ComputerAction, screen: A11ySnapshot): string =>
  action.type === 'click' ? (screen.nodes.find((n) => n.id === action.elementId)?.name || action.label || '').trim() : '';

/** What an action in the window in front does to files, seen from the outside. */
function filesOnScreen(action: ComputerAction, screen: A11ySnapshot, places: Places): Need[] {
  const manager = FILE_MANAGER.test(screen.processName);
  const title = screen.windowTitle.trim();
  const saving = !manager && SAVE_WINDOW.test(title);
  const picking = !manager && !saving && OPEN_WINDOW.test(title) && (Boolean(screen.folder) || screen.nodes.some((n) => n.role === 'Edit' && NAME_FIELD.test(n.name)));
  const label = labelOf(action, screen);
  const keys = action.type === 'hotkey' ? normalizeHotkey(action.keys) : undefined;
  const main = keys && (keys.modifiers.includes('ctrl') || keys.modifiers.includes('meta'));

  if (manager || saving || picking) {
    const folder = folderOf(screen, places.home);
    const typed = action.type === 'type' ? pathsIn(action.text) : [];
    const change = saving || (manager && (action.type === 'drag' || CHANGES_FILES.test(label) || Boolean(keys && ((main && ['v', 'x', 'z'].includes(keys.key)) || ['delete', 'backspace', 'f2'].includes(keys.key)))));
    const needs = typed.map((p) => file(change, { path: p }));
    // Opening something inside the folder is judged as that thing.
    if (manager && action.type === 'click' && action.button === 'double' && label) return [file(false, folder.path ? { path: `${folder.path.replace(/[\\/]+$/, '')}${folder.path.includes('\\') ? '\\' : '/'}${label}` } : { name: label }, screen.processName), ...needs];
    // An address that is typed leads away from here, so this folder does not matter.
    if (needs.length > 0 && !change) return needs;
    if (action.type === 'move' || action.type === 'scroll') return [file(false, folder, screen.processName)];
    return [file(change, folder, screen.processName), ...needs];
  }
  const saves = (main && keys?.key === 's') || (action.type === 'click' && SAVES.test(label));
  // In a browser, "Save" is a button of the page.
  if (saves && !isBrowser(screen.processName)) return [file(true, { name: title.split(/\s+[-–—|]\s+/)[0].replace(/^[*•●]\s*/, '') || screen.processName }, screen.processName)];
  return [];
}

const LINK = /\b(?:https?|ftp|smb|ssh|rtsp|wss?):\/\/[^\s"'<>]+/gi;
const hostIn = (link: string): string | undefined => {
  try {
    return new URL(link).hostname;
  } catch {
    return undefined;
  }
};
/** \\\\nas\\photos is on nas. */
const hostOfPath = (p: string): string | undefined => p.match(/^(?:\\\\|\/\/)([^\\/?.][^\\/]*)/)?.[1];

/** The devices on the local network that an action goes to, by name or address. */
export function hostsOf(action: ComputerAction, screen: A11ySnapshot | undefined): string[] {
  const texts = (v: unknown, depth = 0): string[] => (typeof v === 'string' ? [v] : depth < 8 && v && typeof v === 'object' ? Object.values(v).flatMap((x) => texts(x, depth + 1)) : []);
  const found = new Set<string | undefined>();
  const read = (text: string) => {
    for (const link of text.match(LINK) ?? []) found.add(hostIn(link));
    for (const p of pathsIn(text)) found.add(hostOfPath(p));
  };
  if (action.type === 'open_url' || action.type === 'fetch_url') found.add(hostIn(/^[a-z][a-z0-9+.-]*:\/\//i.test(action.url) ? action.url : `http://${action.url}`));
  if (action.type === 'open_file') read(action.path);
  if (action.type === 'mcp_call') for (const t of texts(action.arguments ?? (action as { args?: unknown }).args)) (read(t), t.length < 100 && /^[\w.-]+$/.test(t) && /\d+\.\d+\.\d+\.\d+|\.(local|lan)$/i.test(t) && found.add(t));
  if (screen && ['click', 'type', 'hotkey', 'drag'].includes(action.type)) {
    if (action.type === 'type') read(action.text);
    if (isBrowser(screen.processName) && screen.activeUrl) found.add(hostIn(/^[a-z][a-z0-9+.-]*:\/\//i.test(screen.activeUrl) ? screen.activeUrl : `http://${screen.activeUrl}`));
    if (FILE_MANAGER.test(screen.processName)) found.add(hostOfPath(folderOf(screen, '').path ?? ''));
  }
  return [...found].filter((h): h is string => Boolean(h) && isLocalHost(h!));
}

/** Everything one action touches that the user can have an opinion about. */
export function needsOf(action: ComputerAction, screen: A11ySnapshot | undefined, places: Places): Need[] {
  switch (action.type) {
    case 'save_document':
      return [file(true, { path: path.join(places.documents, path.basename(action.filename)) })];
    case 'open_file':
      return [file(false, { path: places.resolve(action.path) })];
    case 'clipboard_write':
      return [feature('clipboard')];
    case 'fetch_url':
      return [feature('readWeb')];
    case 'open_url':
      return [feature('openWeb')];
    case 'remember':
      return [feature('memory')];
    case 'automate':
      return [feature('automations')];
    case 'power':
      return action.what === 'shutdown' || action.what === 'restart' ? [feature('power')] : [];
    case 'sign_in':
      return [feature('signIn')];
    case 'sign_up':
      return [feature('signUp')];
    case 'mcp_call': {
      const change = WRITING_TOOL.test(action.toolName.replace(/([a-z])([A-Z])/g, '$1_$2'));
      return [feature(toolFeature(action.serverId), action.serverId), ...pathsIn(action.arguments ?? (action as { args?: unknown }).args).map((p) => file(change, { path: p }))];
    }
    case 'focus_window':
      return isPhone(action.appName) ? [device('phone')] : [];
    case 'click':
    case 'type':
    case 'hotkey':
    case 'key_hold':
    case 'drag':
    case 'scroll':
    case 'move':
      break;
    default:
      return [];
  }
  if (!screen) return [];
  const needs: Need[] = isPhone(screen.processName) ? [device('phone')] : [];
  const keys = action.type === 'hotkey' ? normalizeHotkey(action.keys) : undefined;
  const enter = (action.type === 'type' && (action.pressEnter || /[\r\n]/.test(action.text))) || (keys?.key === 'return' && keys.modifiers.length === 0);
  if (isTerminal(screen.processName, screen.windowTitle)) return enter ? [...needs, feature('terminal')] : needs;
  const label = labelOf(action, screen);
  if ((action.type === 'click' && PRINT.test(label) && (PRINT_WINDOW.test(screen.windowTitle) || screen.nodes.some((n) => /^(printer|copies|exemplaren|aantal)\b/i.test(n.name)))) || (enter && PRINT_WINDOW.test(screen.windowTitle))) needs.push(device('printer'));
  if (action.type === 'click' && CAMERA.test(label)) needs.push(device('camera'));
  if (action.type === 'click' && CALL.test(label)) needs.push(device('camera'), device('microphone'));
  if (action.type === 'click' && MIC.test(label)) needs.push(device('microphone'));
  return [...needs, ...filesOnScreen(action, screen, places)];
}
