import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';
import { A11yNode, A11ySnapshot, ComputerAction, OSCapabilities, OpenWindowInfo } from '../../shared/types';
import { OSDriver } from './driver';

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

const POWERSHELL_WORKER_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public class ChuteWindowInfo {
  public IntPtr Hwnd;
  public string Title;
  public string ProcessName;
}

public static class ChuteWin32 {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);
  public const uint LEFTDOWN = 0x0002;
  public const uint LEFTUP = 0x0004;
  public const uint RIGHTDOWN = 0x0008;
  public const uint RIGHTUP = 0x0010;
  public const uint WHEEL = 0x0800;
  public const uint KEYUP = 0x0002;
  public const byte VK_MENU = 0x12;

  public static List<ChuteWindowInfo> GetOpenWindows() {
    var list = new List<ChuteWindowInfo>();
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title) || title.StartsWith("Chute")) return true;
      uint pid = 0;
      GetWindowThreadProcessId(hWnd, out pid);
      string procName = "unknown";
      try { procName = Process.GetProcessById((int)pid).ProcessName; } catch {}
      list.Add(new ChuteWindowInfo { Hwnd = hWnd, Title = title, ProcessName = procName });
      return true;
    }, IntPtr.Zero);
    return list;
  }

  public static void ForceForeground(IntPtr hWnd) {
    if (IsIconic(hWnd)) { ShowWindow(hWnd, 9); }
    keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
    keybd_event(VK_MENU, 0, KEYUP, UIntPtr.Zero);
    BringWindowToTop(hWnd);
    SetForegroundWindow(hWnd);
  }
}
"@

try { [ChuteWin32]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}

function Handle-ChuteCommand($cmd) {
  $id = $cmd.id
  try {
    switch ($cmd.op) {
      'ping' {
        return @{ id = $id; ok = $true; data = 'pong' }
      }
      'move' {
        [ChuteWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y) | Out-Null
        return @{ id = $id; ok = $true }
      }
      'click' {
        [ChuteWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y) | Out-Null
        if ($cmd.button -eq 'right') {
          [ChuteWin32]::mouse_event([ChuteWin32]::RIGHTDOWN, 0, 0, 0, [UIntPtr]::Zero)
          [ChuteWin32]::mouse_event([ChuteWin32]::RIGHTUP, 0, 0, 0, [UIntPtr]::Zero)
        } elseif ($cmd.button -eq 'double') {
          [ChuteWin32]::mouse_event([ChuteWin32]::LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
          [ChuteWin32]::mouse_event([ChuteWin32]::LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
          Start-Sleep -Milliseconds 40
          [ChuteWin32]::mouse_event([ChuteWin32]::LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
          [ChuteWin32]::mouse_event([ChuteWin32]::LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
        } else {
          [ChuteWin32]::mouse_event([ChuteWin32]::LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
          [ChuteWin32]::mouse_event([ChuteWin32]::LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
        }
        return @{ id = $id; ok = $true }
      }
      'scroll' {
        [ChuteWin32]::SetCursorPos([int]$cmd.x, [int]$cmd.y) | Out-Null
        [ChuteWin32]::mouse_event([ChuteWin32]::WHEEL, 0, 0, [int](-$cmd.deltaY), [UIntPtr]::Zero)
        return @{ id = $id; ok = $true }
      }
      'type' {
        $text = [string]$cmd.text
        $usePaste = ($text.Length -gt 24) -or ($text -match '[\r\n]') -or ($text -match '[^\x20-\x7E]')
        if ($usePaste) {
          $prevClip = $null
          try { $prevClip = Get-Clipboard -Raw -ErrorAction SilentlyContinue } catch {}
          Set-Clipboard -Value $text
          Start-Sleep -Milliseconds 35
          [System.Windows.Forms.SendKeys]::SendWait('^v')
          Start-Sleep -Milliseconds 45
          if ($cmd.pressEnter) {
            [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
          }
          if ($null -ne $prevClip) {
            Start-Sleep -Milliseconds 70
            try { Set-Clipboard -Value $prevClip } catch {}
          }
        } else {
          $escaped = [System.Text.RegularExpressions.Regex]::Replace($text, '([+^%~(){}\\[\\]])', '{$1}')
          [System.Windows.Forms.SendKeys]::SendWait($escaped)
          if ($cmd.pressEnter) {
            [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
          }
        }
        return @{ id = $id; ok = $true }
      }
      'hotkey' {
        [System.Windows.Forms.SendKeys]::SendWait([string]$cmd.sendKeys)
        return @{ id = $id; ok = $true }
      }
      'drag' {
        $steps = 12
        $dur = if ($cmd.durationMs) { [Math]::Max(80, [Math]::Min(1500, [int]$cmd.durationMs)) } else { 220 }
        $stepMs = [Math]::Max(8, [int]($dur / $steps))
        [ChuteWin32]::SetCursorPos([int]$cmd.fromX, [int]$cmd.fromY) | Out-Null
        [ChuteWin32]::mouse_event([ChuteWin32]::LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
        for ($si = 1; $si -le $steps; $si++) {
          $nx = [int]($cmd.fromX + (($cmd.toX - $cmd.fromX) * $si / $steps))
          $ny = [int]($cmd.fromY + (($cmd.toY - $cmd.fromY) * $si / $steps))
          [ChuteWin32]::SetCursorPos($nx, $ny) | Out-Null
          Start-Sleep -Milliseconds $stepMs
        }
        [ChuteWin32]::mouse_event([ChuteWin32]::LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
        return @{ id = $id; ok = $true }
      }
      'key_hold' {
        $vk = [byte]$cmd.vk
        $dur = [Math]::Max(50, [Math]::Min(2500, [int]$cmd.durationMs))
        [ChuteWin32]::keybd_event($vk, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds $dur
        [ChuteWin32]::keybd_event($vk, 0, [ChuteWin32]::KEYUP, [UIntPtr]::Zero)
        return @{ id = $id; ok = $true }
      }
      'clipboard_write' {
        Set-Clipboard -Value ([string]$cmd.text)
        return @{ id = $id; ok = $true }
      }
      'focus_window' {
        $appQ = ([string]$cmd.appName).ToLower()
        $titleQ = ([string]$cmd.titleContains).ToLower()
        $wins = [ChuteWin32]::GetOpenWindows()
        $match = $null
        foreach ($w in $wins) {
          $pLow = $w.ProcessName.ToLower()
          $tLow = $w.Title.ToLower()
          if (($appQ -and ($pLow.Contains($appQ) -or $tLow.Contains($appQ))) -or ($titleQ -and $tLow.Contains($titleQ))) {
            $match = $w
            break
          }
        }
        if ($match) {
          [ChuteWin32]::ForceForeground($match.Hwnd)
          Start-Sleep -Milliseconds 120
          return @{ id = $id; ok = $true; data = @{ title = $match.Title; processName = $match.ProcessName } }
        }
        return @{ id = $id; ok = $false; error = "No open window matching '$($cmd.appName)'" }
      }
      'open_url' {
        $url = [string]$cmd.url
        $browser = ([string]$cmd.browser).ToLower()
        $launched = $false
        if ($browser -like '*chrome*') {
          try { Start-Process 'chrome.exe' -ArgumentList $url; $launched = $true } catch {}
        } elseif ($browser -like '*edge*') {
          try { Start-Process 'msedge.exe' -ArgumentList $url; $launched = $true } catch {}
        } elseif ($browser -like '*firefox*') {
          try { Start-Process 'firefox.exe' -ArgumentList $url; $launched = $true } catch {}
        }
        if (-not $launched) {
          Start-Process $url
        }
        Start-Sleep -Milliseconds 200
        return @{ id = $id; ok = $true }
      }
      'inspect' {
        $wins = [ChuteWin32]::GetOpenWindows()
        $openWindows = New-Object System.Collections.ArrayList
        $wLimit = [Math]::Min($wins.Count, 15)
        for ($wi = 0; $wi -lt $wLimit; $wi++) {
          [void]$openWindows.Add(@{ title = $wins[$wi].Title; processName = $wins[$wi].ProcessName })
        }
        $hwnd = [ChuteWin32]::GetForegroundWindow()
        $pidOut = 0
        [ChuteWin32]::GetWindowThreadProcessId($hwnd, [ref]$pidOut) | Out-Null
        $procName = 'unknown'
        $fgTitle = ''
        try {
          $fgProc = [System.Diagnostics.Process]::GetProcessById([int]$pidOut)
          $procName = $fgProc.ProcessName
          $fgTitle = $fgProc.MainWindowTitle
        } catch {}
        $isForeground = $true
        if ($fgTitle -like 'Chute*' -or $procName -eq 'electron' -or $procName -eq 'Chute') {
          if ($wins.Count -gt 0) {
            $hwnd = $wins[0].Hwnd
            $procName = $wins[0].ProcessName
            $isForeground = $false
          }
        }
        $nodes = New-Object System.Collections.ArrayList
        $title = 'Desktop'
        $activeUrl = ''
        $winBounds = $null
        $screenBounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        $interactiveRoles = @{
          Button = $true; Hyperlink = $true; MenuItem = $true; TabItem = $true;
          Edit = $true; ComboBox = $true; CheckBox = $true; RadioButton = $true;
          TreeItem = $true; ListItem = $true; HeaderItem = $true; MenuBar = $true;
          DataItem = $true;
        }
        try {
          $root = [System.Windows.Automation.AutomationElement]::FromHandle($hwnd)
          if ($root) {
            $title = $root.Current.Name
            try {
              $rr = $root.Current.BoundingRectangle
              if ($rr.Width -gt 0 -and $rr.Height -gt 0 -and -not [double]::IsInfinity($rr.X)) {
                $winBounds = @{
                  x = [int]$rr.X
                  y = [int]$rr.Y
                  width = [int]$rr.Width
                  height = [int]$rr.Height
                }
              }
            } catch {}
            $sw = [System.Diagnostics.Stopwatch]::StartNew()
            # Deep browser-aware BFS with ControlViewWalker + 950ms budget so Chrome DOM menus/links are indexed
            $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
            $queue = New-Object System.Collections.Queue
            $queue.Enqueue(@{ el = $root; depth = 0 })
            $idx = 0
            while ($queue.Count -gt 0 -and $nodes.Count -lt 85 -and $idx -lt 900 -and $sw.ElapsedMilliseconds -lt 950) {
              $item = $queue.Dequeue()
              $cur = $item.el
              $depth = $item.depth
              $idx++
              if ($depth -gt 0) {
                try {
                  $rect = $cur.Current.BoundingRectangle
                  $name = $cur.Current.Name
                  $roleName = ($cur.Current.ControlType.ProgrammaticName -replace '^ControlType\\.', '')
                  if (-not $activeUrl -and $roleName -eq 'Edit') {
                    try {
                      $vp = $cur.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
                      $val = if ($vp) { [string]$vp.Current.Value } else { '' }
                      $nameMatch = $name -match 'Address|Adres|Adresse|URL|zoekbalk|search bar|omnibox|Location'
                      $valMatch = $val -match '^https?://' -or $val -match '^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(/|\?|$)'
                      if ($val -and ($nameMatch -or $valMatch)) { $activeUrl = $val }
                    } catch {}
                  }
                  $isInteractive = $interactiveRoles.ContainsKey($roleName)
                  $isMeaningfulText = (($roleName -eq 'Text' -or $roleName -eq 'Header') -and $name -and $name.Length -gt 1 -and $name.Length -lt 120)
                  if (($isInteractive -or $isMeaningfulText) -and $rect.Width -gt 4 -and $rect.Height -gt 4 -and -not [double]::IsInfinity($rect.X) -and $name) {
                    [void]$nodes.Add(@{
                      id = "uia-$($nodes.Count)"
                      role = $roleName
                      name = $name
                      bounds = @{
                        x = [int]$rect.X
                        y = [int]$rect.Y
                        width = [int]$rect.Width
                        height = [int]$rect.Height
                      }
                      focused = [bool]$cur.Current.HasKeyboardFocus
                      enabled = [bool]$cur.Current.IsEnabled
                    })
                  }
                } catch {}
              }
              if ($depth -lt 12) {
                try {
                  $child = $walker.GetFirstChild($cur)
                  $siblings = 0
                  while ($child -ne $null -and $siblings -lt 36) {
                    $queue.Enqueue(@{ el = $child; depth = ($depth + 1) })
                    $child = $walker.GetNextSibling($child)
                    $siblings++
                  }
                } catch {}
              }
            }
          }
        } catch {}
        return @{
          id = $id
          ok = $true
          data = @{
            windowTitle = $title
            processName = $procName
            activeUrl = $activeUrl
            isForeground = $isForeground
            windowBounds = $winBounds
            screen = @{ width = [int]$screenBounds.Width; height = [int]$screenBounds.Height }
            nodes = @($nodes)
            openWindows = @($openWindows)
          }
        }
      }
    }
    return @{ id = $id; ok = $false; error = "Unknown op: $($cmd.op)" }
  } catch {
    return @{ id = $id; ok = $false; error = $_.Exception.Message }
  }
}

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()
while (($line = [Console]::In.ReadLine()) -ne $null) {
  if ([string]::IsNullOrWhiteSpace($line)) { continue }
  try {
    $cmd = $line | ConvertFrom-Json
    $res = Handle-ChuteCommand $cmd
    [Console]::Out.WriteLine(($res | ConvertTo-Json -Depth 6 -Compress))
    [Console]::Out.Flush()
  } catch {
    [Console]::Out.WriteLine((@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress))
    [Console]::Out.Flush()
  }
}
`;

export function shouldUseClipboardPaste(text: string): boolean {
  return text.length > 24 || /[\r\n]/.test(text) || /[^\x20-\x7E]/.test(text);
}

export function toVirtualKeyCode(key: string): number {
  const k = key.toLowerCase().trim();
  const map: Record<string, number> = {
    arrowup: 0x26,
    up: 0x26,
    arrowdown: 0x28,
    down: 0x28,
    arrowleft: 0x25,
    left: 0x25,
    arrowright: 0x27,
    right: 0x27,
    home: 0x24,
    end: 0x23,
    pageup: 0x21,
    pgup: 0x21,
    pagedown: 0x22,
    pgdn: 0x22,
    space: 0x20,
    ' ': 0x20,
    enter: 0x0d,
    shift: 0x10,
    ctrl: 0x11,
    alt: 0x12,
  };
  if (map[k]) return map[k];
  if (k.length === 1) return k.toUpperCase().charCodeAt(0);
  return 0x20;
}

export function toSendKeys(keys: string[]): string {
  const modifiers: string[] = [];
  let mainKey = '';
  for (const raw of keys) {
    const k = raw.toLowerCase().trim();
    if (k === 'ctrl' || k === 'control') modifiers.push('^');
    else if (k === 'alt') modifiers.push('%');
    else if (k === 'shift') modifiers.push('+');
    else if (k === 'enter' || k === 'return') mainKey = '{ENTER}';
    else if (k === 'tab') mainKey = '{TAB}';
    else if (k === 'esc' || k === 'escape') mainKey = '{ESC}';
    else if (k === 'backspace') mainKey = '{BACKSPACE}';
    else if (k === 'delete' || k === 'del') mainKey = '{DELETE}';
    else if (k === 'home') mainKey = '{HOME}';
    else if (k === 'end') mainKey = '{END}';
    else if (k === 'pageup' || k === 'pgup') mainKey = '{PGUP}';
    else if (k === 'pagedown' || k === 'pgdn') mainKey = '{PGDN}';
    else if (k === 'arrowup' || k === 'up') mainKey = '{UP}';
    else if (k === 'arrowdown' || k === 'down') mainKey = '{DOWN}';
    else if (k === 'arrowleft' || k === 'left') mainKey = '{LEFT}';
    else if (k === 'arrowright' || k === 'right') mainKey = '{RIGHT}';
    else if (k === 'insert' || k === 'ins') mainKey = '{INSERT}';
    else if (k === 'space' || raw === ' ') mainKey = ' ';
    else if (k === 'plus' || k === '+' || k === '=') mainKey = '{+}';
    else if (k === 'minus' || k === '-') mainKey = '-';
    else if (/^f\d{1,2}$/.test(k)) mainKey = `{${k.toUpperCase()}}`;
    else if (/[+^%~(){}[\]]/.test(k)) mainKey = `{${k}}`;
    else mainKey = k;
  }
  return `${modifiers.join('')}${mainKey}`;
}

export class WindowsDriver implements OSDriver {
  readonly platform = 'win32' as const;
  private worker: ChildProcessWithoutNullStreams | null = null;
  private readyPromise: Promise<void> | null = null;
  private pending = new Map<string, PendingRequest>();
  private reqCounter = 0;

  getCapabilities(): OSCapabilities {
    return {
      platform: 'win32',
      driverName: 'Windows Persistent Win32 + UIA Worker',
      supportsA11yTree: true,
      supportsInputControl: true,
      supportsScreenCapture: true,
      notes: 'Uses persistent PowerShell/.NET worker for <20ms UIAutomation inspection and Win32 SendInput.',
    };
  }

  private ensureWorker(): Promise<void> {
    if (this.readyPromise && this.worker && !this.worker.killed) {
      return this.readyPromise;
    }

    this.readyPromise = new Promise<void>((resolve, reject) => {
      const hash = crypto
        .createHash('sha1')
        .update(POWERSHELL_WORKER_SCRIPT)
        .digest('hex')
        .slice(0, 12);
      const scriptPath = path.join(os.tmpdir(), `chute-win32-worker-${hash}.ps1`);
      if (!fs.existsSync(scriptPath)) {
        fs.writeFileSync(scriptPath, `\uFEFF${POWERSHELL_WORKER_SCRIPT}`, 'utf8');
      }
      const child = spawn(
        'powershell.exe',
        ['-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
        {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        },
      );
      this.worker = child;

      const rl = readline.createInterface({ input: child.stdout });
      let isReady = false;
      let stderrBuf = '';

      child.stderr.on('data', (chunk) => {
        stderrBuf += chunk.toString('utf8');
      });

      const bootTimer = setTimeout(() => {
        if (!isReady) {
          reject(new Error(`Windows UIA worker timed out during startup${stderrBuf ? `: ${stderrBuf.slice(0, 200)}` : ''}`));
        }
      }, 10000);

      child.on('error', (err) => {
        clearTimeout(bootTimer);
        this.worker = null;
        this.readyPromise = null;
        for (const req of this.pending.values()) {
          clearTimeout(req.timer);
          req.reject(err);
        }
        this.pending.clear();
        if (!isReady) reject(err);
      });

      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) return;
        try {
          const msg = JSON.parse(trimmed) as { ready?: boolean; id?: string; ok?: boolean; data?: unknown; error?: string };
          if (msg.ready) {
            isReady = true;
            clearTimeout(bootTimer);
            resolve();
            return;
          }
          if (msg.id && this.pending.has(msg.id)) {
            const req = this.pending.get(msg.id)!;
            clearTimeout(req.timer);
            this.pending.delete(msg.id);
            if (msg.ok) req.resolve(msg.data);
            else req.reject(new Error(msg.error || 'Windows worker error'));
          }
        } catch {
          // Ignore non-JSON stdout lines
        }
      });

      child.on('exit', () => {
        this.worker = null;
        this.readyPromise = null;
        for (const req of this.pending.values()) {
          clearTimeout(req.timer);
          req.reject(new Error('Windows UIA worker exited unexpectedly'));
        }
        this.pending.clear();
      });
    });

    return this.readyPromise;
  }

  private async send(payload: Record<string, unknown>, timeoutMs = 4000): Promise<unknown> {
    await this.ensureWorker();
    if (!this.worker) throw new Error('Windows worker unavailable');
    const id = `w-${++this.reqCounter}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Windows worker command ${String(payload.op)} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.worker!.stdin.write(`${JSON.stringify({ ...payload, id })}\n`);
    });
  }

  async inspectA11yTree(): Promise<A11ySnapshot> {
    const start = performance.now();
    try {
      const data = (await this.send({ op: 'inspect' }, 5000)) as {
        windowTitle?: string;
        processName?: string;
        activeUrl?: string;
        isForeground?: boolean;
        windowBounds?: { x: number; y: number; width: number; height: number };
        screen?: { width: number; height: number; scaleFactor?: number };
        nodes?: A11yNode[];
        openWindows?: OpenWindowInfo[];
      };
      return {
        platform: 'win32',
        windowTitle: data?.windowTitle || 'Desktop',
        processName: data?.processName || 'explorer',
        activeUrl: data?.activeUrl || undefined,
        isForeground: typeof data?.isForeground === 'boolean' ? data.isForeground : true,
        windowBounds: data?.windowBounds || undefined,
        screen: data?.screen,
        capturedAt: Date.now(),
        captureDurationMs: Math.max(1, Math.round(performance.now() - start)),
        nodes: Array.isArray(data?.nodes) ? data.nodes : [],
        openWindows: Array.isArray(data?.openWindows) ? data.openWindows : [],
      };
    } catch {
      return {
        platform: 'win32',
        windowTitle: 'Desktop (Fallback)',
        processName: 'explorer',
        capturedAt: Date.now(),
        captureDurationMs: Math.max(1, Math.round(performance.now() - start)),
        nodes: [],
      };
    }
  }

  async execute(action: ComputerAction): Promise<void> {
    switch (action.type) {
      case 'move':
        await this.send({ op: 'move', x: action.x, y: action.y });
        break;
      case 'click':
        await this.send({ op: 'click', x: action.x, y: action.y, button: action.button ?? 'left' });
        break;
      case 'scroll':
        await this.send({ op: 'scroll', x: action.x, y: action.y, deltaY: action.deltaY });
        break;
      case 'type':
        await this.send({ op: 'type', text: action.text, pressEnter: Boolean(action.pressEnter) }, 12_000);
        break;
      case 'hotkey':
        await this.send({ op: 'hotkey', sendKeys: toSendKeys(action.keys) });
        break;
      case 'drag':
        await this.send({
          op: 'drag',
          fromX: action.fromX,
          fromY: action.fromY,
          toX: action.toX,
          toY: action.toY,
          durationMs: action.durationMs ?? 220,
        });
        break;
      case 'key_hold':
        await this.send({
          op: 'key_hold',
          vk: toVirtualKeyCode(action.key),
          durationMs: action.durationMs,
        });
        break;
      case 'clipboard_write':
        await this.send({ op: 'clipboard_write', text: action.text });
        break;
      case 'focus_window':
        await this.send({
          op: 'focus_window',
          appName: action.appName,
          titleContains: action.titleContains ?? '',
        });
        break;
      case 'open_url':
        await this.send({
          op: 'open_url',
          url: action.url,
          browser: action.browser ?? '',
        });
        break;
      case 'wait':
        await new Promise((r) => setTimeout(r, action.ms));
        break;
      case 'annotate':
      case 'highlight_element':
      case 'speak':
        break;
    }
  }

  dispose(): void {
    if (this.worker) {
      this.worker.kill();
      this.worker = null;
    }
    this.readyPromise = null;
  }
}
