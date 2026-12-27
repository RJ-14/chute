// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { folderOf, needsOf, Places } from '../src/main/permissions/needs';
import { driveKind, ownShare, pathsIn, realPath } from '../src/main/permissions/paths';
import { decideNeed } from '../src/shared/permissions';
import { A11ySnapshot, ComputerAction } from '../src/shared/types';

const places: Places = { documents: path.join('/home/me', 'Documents', 'Chute'), home: '/home/me', resolve: (f) => (path.isAbsolute(f) ? f : path.join('/home/me/Documents/Chute', f)) };
type Control = [role: string, name: string, value?: string];
const screen = (processName: string, windowTitle: string, controls: Control[] = []): A11ySnapshot => ({
  platform: 'win32', processName, windowTitle, capturedAt: 0, captureDurationMs: 0,
  nodes: controls.map(([role, name, value], i) => ({ id: name, role, name, value, bounds: { x: 0, y: i * 30, width: 100, height: 20 } })),
});
const press = (label: string, button?: 'double' | 'right'): ComputerAction => ({ type: 'click', x: 1, y: 1, elementId: label, label, button });
const keys = (...k: string[]): ComputerAction => ({ type: 'hotkey', keys: k });
const needs = (a: ComputerAction, s?: A11ySnapshot) => needsOf(a, s, places);

describe('what Chute does itself', () => {
  it('names the file or feature', () => {
    expect(needs({ type: 'save_document', filename: '../../evil.md', content: 'x' })).toEqual([{ kind: 'file', change: true, path: path.join(places.documents, 'evil.md') }]);
    expect(needs({ type: 'open_file', path: 'a.pdf' })).toEqual([{ kind: 'file', change: false, path: path.join('/home/me/Documents/Chute', 'a.pdf') }]);
    for (const [action, id] of [[{ type: 'clipboard_write', text: 'x' }, 'clipboard'], [{ type: 'fetch_url', url: 'https://a.nl' }, 'readWeb'], [{ type: 'open_url', url: 'https://a.nl' }, 'openWeb'], [{ type: 'power', what: 'shutdown' }, 'power'], [{ type: 'sign_in' }, 'signIn'], [{ type: 'sign_up' }, 'signUp'], [{ type: 'remember', content: 'x' }, 'memory'], [{ type: 'automate', when: 1, steps: 1 }, 'automations']] as Array<[ComputerAction, string]>) expect(needs(action)).toEqual([{ kind: 'feature', id }]);
    expect([needs({ type: 'wait', ms: 1 }), needs({ type: 'power', what: 'sleep' })]).toEqual([[], []]);
  });
  it('finds every path a tool is given, however deep', () => {
    const call = (toolName: string, args: Record<string, unknown>): ComputerAction => ({ type: 'mcp_call', serverId: 'files', toolName, arguments: args });
    expect(needs(call('read_file', { options: [{ path: 'C:\\Tax\\a.txt' }], note: 'and/or' }))).toEqual([{ kind: 'feature', id: 'tool:files', name: 'files' }, { kind: 'file', change: false, path: 'C:\\Tax\\a.txt' }]);
    expect(needs(call('writeFile', { path: '/etc/hosts', content: 'x' }))[1]).toMatchObject({ change: true, path: '/etc/hosts' });
    expect(pathsIn(['file:///tmp/a', '~/x', '\\\\nas\\photos', '"D:/a b"', 'https://a.nl/x', '// remark', 'yes', 3, null, { a: '/x\n/y' }])).toEqual(['file:///tmp/a', '~/x', '\\\\nas\\photos', '"D:/a b"', '/x', '/y']);
  });
});

describe('what it does in windows', () => {
  const explorer = (title = 'Holiday', controls: Control[] = [['Edit', 'Address', 'C:\\Users\\me\\Holiday']]) => screen('explorer', title, [...controls, ['ListItem', 'Tax'], ['Button', 'New folder']]);
  it('reads the folder of the file manager', () => {
    expect(folderOf(explorer(), '/home/me')).toEqual({ path: 'C:\\Users\\me\\Holiday' });
    expect(folderOf(screen('explorer', 'Downloads - File Explorer'), '/home/me')).toEqual({ path: path.join('/home/me', 'Downloads') });
    expect(folderOf(screen('explorer', 'Tax - Verkenner'), '/home/me')).toEqual({ name: 'Tax' });
    expect(folderOf(screen('explorer', 'x', [['ToolBar', 'Address: C:\\Users\\me\\Tax']]), '/home/me')).toEqual({ path: 'C:\\Users\\me\\Tax' });
  });
  it('trusts the folder Windows gives over the title', () => {
    expect(folderOf({ ...screen('explorer', '2026 - File Explorer'), folder: 'C:\\Users\\me\\Tax\\2026' }, '/home/me')).toEqual({ path: 'C:\\Users\\me\\Tax\\2026' });
    expect(folderOf({ ...screen('WINWORD', 'Save As'), folder: 'Documents' }, '/home/me')).toEqual({ path: path.join('/home/me', 'Documents') });
    expect(folderOf({ ...screen('explorer', 'This PC'), folder: '::{20D04FE0-3AEA-1069-A2D8-08002B30309D}' }, '/home/me')).toEqual({ name: 'This PC' });
  });
  it('tells looking from changing there', () => {
    const folder = { kind: 'file', change: false, path: 'C:\\Users\\me\\Holiday' };
    // One click and Enter opens it too.
    expect(needs(press('Tax'), explorer())).toEqual([folder, { ...folder, path: 'C:\\Users\\me\\Holiday\\Tax' }]);
    expect(needs(keys('enter'), explorer())).toEqual([folder]);
    expect(needs({ type: 'key_hold', key: 'Delete', durationMs: 50 }, explorer())).toEqual([{ ...folder, change: true }]);
    for (const a of [press('New folder'), keys('ctrl', 'v'), keys('delete'), keys('F2'), { type: 'drag', fromX: 1, fromY: 1, toX: 2, toY: 2 } as ComputerAction]) expect(needs(a, explorer())).toEqual([{ kind: 'file', change: true, path: 'C:\\Users\\me\\Holiday' }]);
    expect(needs(press('Tax', 'double'), explorer())).toEqual([{ kind: 'file', change: false, path: 'C:\\Users\\me\\Holiday\\Tax' }]);
    expect(needs(press('Tax', 'double'), explorer('Somewhere', []))).toEqual([{ kind: 'file', change: false, name: 'Tax', app: 'explorer' }]);
    expect(needs({ type: 'type', text: 'D:\\Private', pressEnter: true }, explorer())).toEqual([{ kind: 'file', change: false, path: 'D:\\Private' }]);
  });
  it('sees a window to save or open, and saving in any app', () => {
    const save = screen('WINWORD', 'Save As', [['Edit', 'File name:', 'a.docx'], ['ToolBar', 'Address: D:\\Work'], ['Button', 'Save']]);
    expect(needs(press('Save'), save)).toEqual([{ kind: 'file', change: true, path: 'D:\\Work' }]);
    const open = screen('chrome', 'Open', [['Edit', 'File name:'], ['ToolBar', 'Address: D:\\Work']]);
    expect(needs({ type: 'type', text: 'C:\\Tax\\a.pdf', pressEnter: true }, open)).toEqual([{ kind: 'file', change: false, path: 'C:\\Tax\\a.pdf' }]);
    expect(needs(keys('ctrl', 's'), screen('notepad', '*plan.txt - Notepad'))).toEqual([{ kind: 'file', change: true, name: 'plan.txt', app: 'notepad' }]);
    // A name in the field is a place in or near that folder, also when it is typed in pieces.
    const typed = (text: string, before = '', s = open) => needsOf({ type: 'type', text }, s, { ...places, typed: before }).map((n) => n.kind === 'file' && (n.path ?? n.name));
    expect(typed('Tax\\a.pdf')).toEqual(['D:\\Work', 'D:\\Work\\Tax\\a.pdf']);
    expect(typed('..\\Tax\\a.pdf')).toEqual(['D:\\Work', 'D:\\Tax\\a.pdf']);
    expect(typed('ax\\a.pdf', 'T')).toEqual(['D:\\Work', 'D:\\Work\\Tax\\a.pdf']);
    expect(typed('"a.pdf" "Tax\\b.pdf"')).toEqual(['D:\\Work', 'D:\\Work\\a.pdf', 'D:\\Work\\Tax\\b.pdf']);
    expect(typed('Tax/a.pdf', '', screen('chrome', 'Open', [['Edit', 'File name:']]))).toEqual(['Open', 'Tax', 'a.pdf']);
    expect(needs(press('Save'), screen('chrome', 'Profile', [['Button', 'Save']]))).toEqual([]);
    expect(needs(press('Next'), screen('notepad', 'x', [['Button', 'Next']]))).toEqual([]);
    expect(needs(press('Open'), screen('chrome', 'Open questions - Forum', [['Button', 'Open']]))).toEqual([]);
  });
  it('sees a file that is opened with the address bar of a browser', () => {
    const browser = (url?: string) => ({ ...screen('chrome', 'New tab'), activeUrl: url });
    const enter = (text: string, before = '') => needsOf({ type: 'type', text, pressEnter: true }, browser(), { ...places, typed: before });
    for (const [text, where] of [['file:///C:/Tax/a%20b.pdf', 'file:///C:/Tax/a%20b.pdf'], ['C:\\Tax\\a.pdf', 'C:\\Tax\\a.pdf'], ['view-source:file:///home/me/a#x', 'file:///home/me/a'], ['/home/me/a.pdf', '/home/me/a.pdf']]) expect(enter(text), text).toEqual([{ kind: 'file', change: false, path: where }]);
    expect(enter('/Tax/a.pdf', 'file:///C:')).toEqual([{ kind: 'file', change: false, path: 'file:///C:/Tax/a.pdf' }]);
    expect(needsOf(keys('enter'), browser(), { ...places, typed: 'C:\\Tax' })).toEqual([{ kind: 'file', change: false, path: 'C:\\Tax' }]);
    expect(needs({ type: 'scroll', x: 1, y: 1, deltaY: 100 }, browser('file:///C:/Tax/a.pdf'))).toEqual([{ kind: 'file', change: false, path: 'file:///C:/Tax/a.pdf' }]);
    for (const text of ['/remind me tomorrow', 'https://a.nl/x', 'and/or', 'news']) expect(enter(text), text).toEqual([]);
    // Text about a path is only text until it is sent off.
    expect(needs({ type: 'type', text: 'C:\\Tax is where it is' }, browser())).toEqual([]);
  });
  it('counts a command when it is sent off', () => {
    const terminal = screen('WindowsTerminal', 'PowerShell');
    expect(needs({ type: 'type', text: 'dir' }, terminal)).toEqual([]);
    for (const a of [{ type: 'type', text: 'dir', pressEnter: true }, { type: 'type', text: 'dir\n' }, keys('enter'), keys('ctrl', 'm'), keys('ctrl', 'v'), keys('ctrl', 'shift', 'v'), keys('shift', 'insert'), press('x', 'right'), { type: 'key_hold', key: 'enter', durationMs: 50 }] as ComputerAction[]) expect(needs(a, terminal)).toEqual([{ kind: 'feature', id: 'terminal' }]);
    expect(needs(keys('enter'), screen('explorer', 'Run'))).toEqual([{ kind: 'feature', id: 'terminal' }]);
    expect(needs(keys('enter'), screen('notepad', 'x'))).toEqual([]);
  });
  it('knows printing, the camera, a call and the phone', () => {
    const ids = (a: ComputerAction, s: A11ySnapshot) => needs(a, s).map((n) => 'id' in n && n.id);
    expect(ids(press('Print'), screen('WINWORD', 'Print', [['Button', 'Print']]))).toEqual(['printer']);
    expect(ids(press('Print'), screen('chrome', 'Recipe', [['Button', 'Print']]))).toEqual([]);
    expect(ids(press('Turn on camera'), screen('chrome', 'Meet', [['Button', 'Turn on camera']]))).toEqual(['camera']);
    expect(ids(press('Join now'), screen('Teams', 'Meeting', [['Button', 'Join now']]))).toEqual(['camera', 'microphone']);
    expect(ids(press('Hi'), screen('PhoneExperienceHost', 'Phone Link', [['Button', 'Hi']]))).toEqual(['phone']);
    expect(needs({ type: 'focus_window', appName: 'Phone Link' })).toEqual([{ kind: 'device', id: 'phone' }]);
  });
});

describe('real paths', () => {
  let dir: string;
  beforeAll(() => {
    dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'chute-perm-')));
    fs.mkdirSync(path.join(dir, 'open'));
    fs.mkdirSync(path.join(dir, 'A private folder'));
    fs.symlinkSync(path.join(dir, 'A private folder'), path.join(dir, 'open', 'link'), 'junction');
  });
  // The link first, or removing the folder trips over it.
  afterAll(() => (fs.unlinkSync(path.join(dir, 'open', 'link')), fs.rmSync(dir, { recursive: true, force: true })));
  it('follow "..", links, quotes and file://, also for what does not exist yet', () => {
    const secret = path.join(dir, 'A private folder');
    for (const way of [path.join(dir, 'open', 'link', 'new.txt'), `${dir}/open/../A private folder/new.txt`, `"${secret}${path.sep}new.txt"`, `file:///${path.join(secret, 'new.txt').replace(/\\/g, '/').replace(/^\//, '').replace(/ /g, '%20')}`]) {
      expect(realPath(way), way).toBe(path.join(secret, 'new.txt'));
      expect(decideNeed('permissive', [{ id: '1', kind: 'file', target: secret, answer: 'never', createdAt: 0 }], { kind: 'file', path: realPath(way), change: false }).says).toBe('never');
    }
  });
  it('knows a share of this computer', () => {
    for (const way of ['\\\\localhost\\C$\\Tax\\a.txt', '\\\\127.0.0.1\\c$\\Tax\\a.txt', `\\\\${os.hostname()}\\C$\\Tax\\a.txt`, '//localhost/C$/Tax/a.txt', '\\\\wsl.localhost\\Ubuntu\\mnt\\c\\Tax\\a.txt'].map((w) => ownShare(w)?.local?.replace(/\//g, '\\'))) expect(way).toBe('C:\\Tax\\a.txt');
    expect([ownShare('\\\\localhost\\Family\\x'), ownShare('\\\\nas\\C$\\x'), ownShare('C:\\x')]).toEqual([{}, undefined, undefined]);
  });
  it.runIf(process.platform === 'win32')('and the other spellings of Windows', async () => {
    expect(realPath(`\\\\?\\${dir}\\open`)).toBe(path.join(dir, 'open'));
    const secret = path.join(dir, 'A private folder');
    const share = (host: string) => `\\\\${host}\\${secret[0]}$${secret.slice(2)}\\new.txt`;
    for (const way of [share('localhost'), `\\\\?\\UNC\\${share('localhost').slice(2)}`, share('localhost').replace('$\\', '$\\x\\..\\')]) expect(realPath(way), way).toBe(path.join(secret, 'new.txt'));
    expect(realPath('%SystemRoot%\\System32').toLowerCase()).toBe(path.join(process.env.SystemRoot!, 'System32').toLowerCase());
    expect(await driveKind('\\\\nas\\photos')).toBe('networkDrive');
    expect(await driveKind(dir)).toBeUndefined();
  });
});
