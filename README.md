<div align="center">

<img src="docs/assets/logo.svg" alt="Freefall Logo" width="88" height="88" />

# Freefall

### Cross-platform real-time computer-use assistant engineered for **speed of thought**

[![Release](https://img.shields.io/github/v/release/RJ-14/freefall?include_prereleases&style=flat-square&color=38bdf8)](https://github.com/RJ-14/freefall/releases/latest)
[![Build & Release](https://img.shields.io/github/actions/workflow/status/RJ-14/freefall/release.yml?style=flat-square&label=Cross-Platform%20Builds)](https://github.com/RJ-14/freefall/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](LICENSE)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-a78bfa?style=flat-square)](#-download--releases)

[Download](#-download--releases) · [Screenshots](#-screenshots) · [Features](#-features) · [Quick Start](#-quick-start) · [Architecture](docs/architecture.md) · [Security](SECURITY.md)

</div>

> [!WARNING]
> **Highly Experimental Software — Use at Your Own Risk.**
> Freefall is an early-stage, experimental open-source project (`v0.1.0-alpha`). When switched from `DRY-RUN` to `LIVE` mode, AI models can directly control your mouse, keyboard, active windows, and browser. Always supervise live sessions, keep Safety Guardrails enabled, and press **`Esc`** (or **`Ctrl/Cmd+Shift+Esc`**) at any time to immediately halt all actions. The authors assume no liability for unintended actions or data loss.

---

## ✨ What Is Freefall?

Inspired by real-time multimodal desktop agents like OpenAI's Skydive, **Freefall** brings live screen awareness, voice & text computer control, on-screen AI cursor annotations, and cinema-grade **Live Captions** to **Windows, macOS, and Linux** — with a focus on **speed of thought**, **provider freedom** (free cloud tiers + local Ollama), and **autonomous goal verification**.

---

## 📸 Screenshots

### Floating HUD, Mode Selector & Free-Model Failover Chain
<p align="center">
  <img src="docs/assets/screenshot-hud-failover.png" alt="Freefall HUD and Free-Model Failover Chain" width="820" />
</p>

### Minimalist Live Captions, AI Cursor & Verified Answers
<p align="center">
  <img src="docs/assets/screenshot-live-caption.png" alt="Freefall Live Captions and AI Cursor Overlay" width="820" />
</p>

### Configurable Realistic Voice & Live Captions
<p align="center">
  <img src="docs/assets/screenshot-voice-captions.png" alt="Freefall Voice and Live Captions Settings" width="820" />
</p>

---

## 🚀 Features

### ⚡ 3-Way Speed-of-Thought Mode Selector
Switch execution methods instantaneously from the floating HUD or with **`Ctrl/Cmd+Shift+M`**:
| Mode | How It Works | Best For |
|---|---|---|
| **Hybrid Turbo** *(Default)* | Speculatively inspects the OS Accessibility Tree while streaming adaptive screen frames when visual context is needed. | Fastest accuracy across browsers, IDEs, and desktop apps. |
| **Live Stream (Skydive)** | Continuous visual frame context + voice barge-in + live on-screen AI cursor and annotations. | Hands-free voice collaboration, visual dashboards, and canvases. |
| **Fast-Path (A11y / Local)** | Skips video encoding entirely — operates strictly on structured OS UI trees for sub-second dispatch. | Instant navigation, low bandwidth, and local Ollama privacy mode. |

### 🧠 Autonomous Actor–Verifier Steering Loop
- Runs multi-step **Observe → Plan → Act → Re-Observe** cycles (up to 12 configurable steps).
- A **separate Supervisor/Verifier model** automatically checks the updated screen whenever the primary model claims to be done — if your goal isn't achieved yet, it steers the primary model with concrete next instructions until the outcome is verified (`✓ Verified`).

### 🔁 User-Definable Free-Model Failover Chain
Automatically falls over from most competent to least competent on rate limits (`429`), errors, or missing keys:
1. **Google Gemini 3 Flash** *(Free Tier — Vision + Fast)*
2. **Groq GPT-OSS 120B** *(Free Tier — Ultra-Fast)*
3. **GitHub Models GPT-4o-mini** *(Free Tier — Vision)*
4. **OpenRouter Free Auto-Router** *(Free Tier)*
5. **Local Ollama** *(100% Free & Offline — includes built-in model downloader & activator)*
6. **Freefall Instant Heuristic** *(Zero-dependency offline fallback)*

One-click **`Get Key ↗`** buttons inside Settings open each provider's exact API key page, and keys are encrypted in your OS keychain (`safeStorage`).

### 💬 Stylish Live Captions & Realistic TTS
- Direct textual answers (e.g., analytics visits, dashboard summaries) appear in a frosted-glass **Live Captions** pill at the bottom of your screen.
- Configurable realistic TTS with **Edge Neural Voices** (free cloud, multilingual English & Dutch), **Kokoro / Piper Local TTS** (free offline), **OS Natural Voices**, and **OpenAI TTS**.

### 🪶 3-Level Collapsible HUD
- **Full HUD** → **Compact Bar** (`560×74px`) → **Side Screen Indicator** (`44×104px` glowing edge pill — click anytime to uncollapse).
- Full-text **Session History** with one-click **Rerun** and **Edit**.

---

## 📦 Download & Releases

Prebuilt installers for **Windows**, **macOS**, and **Linux** are automatically built via GitHub Actions and published on the [**Releases Page**](https://github.com/RJ-14/freefall/releases/latest):

| Platform | Artifacts | Requirements / Notes |
|---|---|---|
| **Windows** | `Freefall-*-win-x64.exe` (NSIS Installer & Portable) | Windows 10/11 (x64). Uses native Win32 `EnumWindows` + `UIAutomation`. |
| **macOS** | `Freefall-*-mac-*.dmg` / `.zip` | macOS 13+. Grant **Accessibility** & **Screen Recording** permissions in System Settings. |
| **Linux** | `Freefall-*-linux-x86_64.AppImage` / `.deb` | X11 (`xdotool`) or Wayland (`ydotool`) + optional `python3-pyatspi` for Accessibility Trees. |

---

## 🛠️ Quick Start (From Source)

```bash
git clone https://github.com/RJ-14/freefall.git
cd freefall
pnpm install
pnpm dev
```

### Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Start Vite renderer + Electron desktop app (HUD + Transparent Overlay) |
| `pnpm typecheck` | Strict TypeScript verification across renderer, preload, and main |
| `pnpm test` | Run Vitest unit, security, orchestration, and UI test suites |
| `pnpm build` | Compile production main + renderer bundles |
| `pnpm package:win` / `mac` / `linux` | Build native installers via `electron-builder` |

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl/Cmd + Shift + Space` | Summon / focus the Freefall HUD |
| `Ctrl/Cmd + Shift + M` | Cycle execution mode (`Hybrid` → `Live Stream` → `Fast-Path`) |
| `Esc` / `Ctrl/Cmd + Shift + Esc` | **Instant Panic Stop** — aborts AI streams, actions, and speech |

---

## 🛡️ Safety & Privacy

- Starts in **`DRY-RUN`** preview mode by default (click the pill in the top bar to switch to **`LIVE`**).
- Built-in **Safety Guardrails** block destructive shell commands and high-impact system hotkeys.
- All API keys are encrypted locally using your OS keychain (`Windows DPAPI` / `macOS Keychain` / `Linux Secret Service`).
- See [SECURITY.md](SECURITY.md) for full details.

---

## 📄 License

Licensed under the [MIT License](LICENSE).
