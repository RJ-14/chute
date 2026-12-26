# Security Policy

## Experimental Status

**Chute is highly experimental computer-use software.** When Live Control mode is enabled, AI models can move your mouse, click UI elements, focus windows, open URLs, and type keyboard input on your desktop. **Use strictly at your own risk.**

## Built-In Safety Measures

- **Dry-Run by Default**: Chute starts in `DRY-RUN` mode so actions are only simulated on the transparent overlay until you explicitly switch to `LIVE`.
- **Instant Panic Stop**: Press `Esc` (or `Ctrl/Cmd+Shift+Esc` globally) to immediately abort in-flight AI streams, OS actions, and speech playback.
- **Action Guardrails**: Blocks high-impact destructive patterns (`rm -rf`, `format`, `shutdown`, `Alt+F4`, etc.) when enabled.
- **Encrypted Key Storage**: API keys are stored via Electron `safeStorage` (Windows DPAPI / macOS Keychain / Linux Secret Service) and never exposed to the renderer process.
- **Vault for Logins (preview)**: Kept in a separate process and encrypted with AES-256-GCM under a master password (scrypt, N=2^17). No model, log, history or MCP client gets a password from it. See below.
- **Sandboxed Renderer**: All BrowserWindows run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.

## The Vault Is a Preview

It has not been reviewed by an independent security expert. Keep your logins in another place too.

It protects against someone who gets the file, another account on the computer, and a model or web page that asks for a password. It does **not** protect against a program that already runs under your own account while the vault is open: such a program can read the screen, the keyboard, the clipboard and the memory of other programs. JavaScript cannot guarantee that a password is wiped from memory after locking.

## Reporting a Vulnerability

Please report security issues via GitHub Security Advisories on the `RJ-14/chute` repository rather than opening a public issue.
