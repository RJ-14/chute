import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { InstallSummaryInfo, OSPlatform, SystemIntegrationStatus } from '../../shared/types';

const execFileAsync = promisify(execFile);

export interface LoginItemAdapter {
  getOpenAtLogin: () => boolean;
  setOpenAtLogin: (enabled: boolean) => void;
}

export class SystemIntegrationService {
  private readonly platform: OSPlatform;
  private readonly appVersion: string;
  private readonly isPackaged: boolean;
  private readonly execPath: string;
  private readonly userDataDir: string;
  private readonly iconPath?: string;
  private readonly loginAdapter: LoginItemAdapter;

  constructor(options: {
    platform?: NodeJS.Platform;
    appVersion: string;
    isPackaged: boolean;
    execPath: string;
    userDataDir: string;
    iconPath?: string;
    loginAdapter: LoginItemAdapter;
  }) {
    const plat = options.platform || process.platform;
    this.platform = plat === 'win32' ? 'win32' : plat === 'darwin' ? 'darwin' : 'linux';
    this.appVersion = options.appVersion;
    this.isPackaged = options.isPackaged;
    this.execPath = options.execPath;
    this.userDataDir = options.userDataDir;
    this.iconPath = options.iconPath;
    this.loginAdapter = options.loginAdapter;
  }

  private getWindowsStartMenuShortcutPath(): string {
    const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
    return path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Chute', 'Chute.lnk');
  }

  private getWindowsDesktopShortcutPath(): string {
    return path.join(os.homedir(), 'Desktop', 'Chute.lnk');
  }

  private getLinuxAutostartPath(): string {
    return path.join(os.homedir(), '.config', 'autostart', 'chute.desktop');
  }

  private getLinuxDesktopEntryPath(): string {
    return path.join(os.homedir(), '.local', 'share', 'applications', 'chute.desktop');
  }

  getLaunchAtStartup(): boolean {
    if (this.platform === 'linux') {
      return fs.existsSync(this.getLinuxAutostartPath());
    }
    try {
      return this.loginAdapter.getOpenAtLogin();
    } catch {
      return false;
    }
  }

  setLaunchAtStartup(enabled: boolean): { ok: boolean; enabled: boolean; error?: string } {
    try {
      if (this.platform === 'linux') {
        const autoPath = this.getLinuxAutostartPath();
        if (enabled) {
          fs.mkdirSync(path.dirname(autoPath), { recursive: true });
          fs.writeFileSync(
            autoPath,
            [
              '[Desktop Entry]',
              'Type=Application',
              'Name=Chute',
              'Comment=Real-time AI computer-use assistant',
              `Exec="${this.execPath}" --autostart`,
              this.iconPath ? `Icon=${this.iconPath}` : 'Icon=chute',
              'X-GNOME-Autostart-enabled=true',
            ].join('\n') + '\n',
            'utf-8',
          );
        } else if (fs.existsSync(autoPath)) {
          fs.unlinkSync(autoPath);
        }
        return { ok: true, enabled };
      }

      this.loginAdapter.setOpenAtLogin(enabled);
      return { ok: true, enabled };
    } catch (err) {
      return {
        ok: false,
        enabled: this.getLaunchAtStartup(),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  readInstallSummary(): InstallSummaryInfo | undefined {
    const summaryPath = path.join(this.userDataDir, 'install-summary.json');
    if (!fs.existsSync(summaryPath)) return undefined;
    try {
      return JSON.parse(fs.readFileSync(summaryPath, 'utf-8')) as InstallSummaryInfo;
    } catch {
      return undefined;
    }
  }

  getStatus(): SystemIntegrationStatus {
    let startMenuInstalled = false;
    let desktopShortcutInstalled = false;

    if (this.platform === 'win32') {
      startMenuInstalled = fs.existsSync(this.getWindowsStartMenuShortcutPath());
      desktopShortcutInstalled = fs.existsSync(this.getWindowsDesktopShortcutPath());
    } else if (this.platform === 'linux') {
      startMenuInstalled = fs.existsSync(this.getLinuxDesktopEntryPath());
    } else if (this.platform === 'darwin') {
      startMenuInstalled = fs.existsSync('/Applications/Chute.app');
    }

    return {
      platform: this.platform,
      appVersion: this.appVersion,
      isPackaged: this.isPackaged,
      launchAtStartup: this.getLaunchAtStartup(),
      startMenuInstalled,
      desktopShortcutInstalled,
      installSummary: this.readInstallSummary(),
    };
  }

  /**
   * Installs Start Menu & Desktop shortcuts on Windows (or .desktop entry on Linux)
   * and writes an install-summary.json marker for installer summary analytics.
   */
  async installSystemShortcuts(options?: {
    createStartMenu?: boolean;
    createDesktop?: boolean;
  }): Promise<{ ok: boolean; status: SystemIntegrationStatus; message: string }> {
    const createStartMenu = options?.createStartMenu !== false;
    const createDesktop = options?.createDesktop !== false;

    try {
      if (this.platform === 'win32') {
        const startMenuLnk = this.getWindowsStartMenuShortcutPath();
        const desktopLnk = this.getWindowsDesktopShortcutPath();
        // Copy icon.ico to a real non-ASAR path on disk so Windows Explorer/Start Menu always renders it
        fs.mkdirSync(this.userDataDir, { recursive: true });
        let iconLoc = this.execPath;
        if (this.iconPath && fs.existsSync(this.iconPath)) {
          try {
            const unpackedIco = path.join(this.userDataDir, 'chute.ico');
            fs.copyFileSync(this.iconPath, unpackedIco);
            iconLoc = unpackedIco;
          } catch {
            iconLoc = this.isPackaged ? this.execPath : this.iconPath;
          }
        }
        const workDir = path.dirname(this.execPath);

        const psLines = [
          '$WshShell = New-Object -ComObject WScript.Shell',
        ];

        const addLnkScript = (lnkPath: string) => {
          const escLnk = lnkPath.replace(/'/g, "''");
          const escDir = path.dirname(lnkPath).replace(/'/g, "''");
          const escTarget = this.execPath.replace(/'/g, "''");
          const escWork = workDir.replace(/'/g, "''");
          const escIcon = iconLoc.replace(/'/g, "''");
          return [
            `New-Item -ItemType Directory -Force -Path '${escDir}' | Out-Null`,
            `$sc = $WshShell.CreateShortcut('${escLnk}')`,
            `$sc.TargetPath = '${escTarget}'`,
            `$sc.WorkingDirectory = '${escWork}'`,
            `$sc.IconLocation = '${escIcon},0'`,
            `$sc.Description = 'Chute — Real-time AI Computer-Use Assistant'`,
            '$sc.Save()',
          ].join('\n');
        };

        if (createStartMenu) psLines.push(addLnkScript(startMenuLnk));
        if (createDesktop) psLines.push(addLnkScript(desktopLnk));

        const encoded = Buffer.from(psLines.join('\n'), 'utf16le').toString('base64');
        await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
          { timeout: 10000 },
        );
      } else if (this.platform === 'linux') {
        const desktopEntryPath = this.getLinuxDesktopEntryPath();
        fs.mkdirSync(path.dirname(desktopEntryPath), { recursive: true });
        fs.writeFileSync(
          desktopEntryPath,
          [
            '[Desktop Entry]',
            'Type=Application',
            'Name=Chute',
            'Comment=Real-time AI computer-use assistant',
            `Exec="${this.execPath}"`,
            this.iconPath ? `Icon=${this.iconPath}` : 'Icon=chute',
            'Terminal=false',
            'Categories=Utility;Development;',
          ].join('\n') + '\n',
          'utf-8',
        );
      } else {
        return {
          ok: false,
          status: this.getStatus(),
          message: 'On macOS, drag Chute.app into /Applications from the downloaded DMG.',
        };
      }

      // Write install summary marker for telemetry & UI
      const summary: InstallSummaryInfo = {
        installedAt: new Date().toISOString(),
        version: this.appVersion,
        installerType: this.platform === 'linux' ? 'linux-desktop' : 'in-app-shortcut',
        startMenuShortcut: createStartMenu,
        desktopShortcut: createDesktop,
        arch: process.arch,
        platform: this.platform,
      };
      fs.mkdirSync(this.userDataDir, { recursive: true });
      fs.writeFileSync(
        path.join(this.userDataDir, 'install-summary.json'),
        JSON.stringify(summary, null, 2),
        'utf-8',
      );

      return {
        ok: true,
        status: this.getStatus(),
        message:
          this.platform === 'win32'
            ? 'Installed Chute to Windows Start Menu & Desktop with the Chute icon.'
            : 'Installed Chute desktop application menu entry.',
      };
    } catch (err) {
      return {
        ok: false,
        status: this.getStatus(),
        message: err instanceof Error ? err.message : 'Failed to create system shortcuts',
      };
    }
  }
}
