# Security Policy

## Experimental Status

**Freefall is highly experimental computer-use software.** When Live Control mode is enabled, AI models can move your mouse, click UI elements, focus windows, open URLs, and type keyboard input on your desktop. **Use strictly at your own risk.**

## Built-In Safety Measures

- **Dry-Run by Default**: Freefall starts in `DRY-RUN` mode so actions are only simulated on the transparent overlay until you explicitly switch to `LIVE`.
- **Instant Panic Stop**: Press `Esc` (or `Ctrl/Cmd+Shift+Esc` globally) to immediately abort in-flight AI streams, OS actions, and speech playback.
- **Action Guardrails**: Blocks high-impact destructive patterns (`rm -rf`, `format`, `shutdown`, `Alt+F4`, etc.) when enabled.
- **Encrypted Key Storage**: API keys are stored via Electron `safeStorage` (Windows DPAPI / macOS Keychain / Linux Secret Service) and never exposed to the renderer process.
- **Sandboxed Renderer**: All BrowserWindows run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.

## Reporting a Vulnerability

Please report security issues via GitHub Security Advisories on the `RJ-14/freefall` repository rather than opening a public issue.
