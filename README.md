<div align="center">

<img src="docs/assets/logo.svg" alt="Chute Logo" width="88" height="88" />

# Chute

### Cross-platform real-time computer-use assistant engineered for **speed of thought**

[![Release](https://img.shields.io/github/v/release/RJ-14/chute?include_prereleases&style=flat-square&color=38bdf8)](https://github.com/RJ-14/chute/releases)
[![Build & Release](https://img.shields.io/github/actions/workflow/status/RJ-14/chute/release.yml?style=flat-square&label=Cross-Platform%20Builds)](https://github.com/RJ-14/chute/actions)
[![License: MIT](https://img.shields.io/badge/License-MIT-34d399?style=flat-square)](LICENSE)
[![Platforms](https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux-a78bfa?style=flat-square)](#-download--releases)

[Website](https://chute.omnisyncfi.nl) · [Download](#-download--releases) · [Screenshots](#-screenshots) · [Features](#-features) · [Skill Hub](https://skills.chute.omnisyncfi.nl/api/skills) · [Build From Source](#-building-from-source) · [Security](SECURITY.md)

</div>

> [!WARNING]
> **Highly Experimental Software — Use at Your Own Risk.**
> Chute is an early-stage, experimental open-source project (`v0.7.x-alpha`). When switched from `DRY-RUN` to `LIVE` mode, AI models can directly control your mouse, keyboard, active windows, and browser. Always supervise live sessions, keep Safety Guardrails enabled, and press **`Esc`** (or **`Ctrl/Cmd+Shift+Esc`**) at any time to immediately halt all actions. The authors assume no liability for unintended actions or data loss.

---

## ✨ What Is Chute?

Inspired by real-time multimodal desktop agents like OpenAI's Skydive, **Chute** brings live screen awareness, voice & text computer control, on-screen AI cursor annotations, and cinema-grade **Live Captions** to **Windows, macOS, and Linux** — with a focus on **speed of thought**, **provider freedom** (free cloud tiers + local Ollama), and **autonomous goal verification**.

---

## 📸 Screenshots

### One Bar, One Orb, Settings in One Place
<p align="center">
  <img src="docs/assets/screenshot-interface.png" alt="Chute's bar with the settings open, showing the eight animated orbs" width="820" />
</p>

### Minimalist Live Captions, AI Cursor & Verified Answers
<p align="center">
  <img src="docs/assets/screenshot-live-caption.png" alt="Chute Live Captions and AI Cursor Overlay" width="820" />
</p>

### Configurable Realistic Voice & Live Captions
<p align="center">
  <img src="docs/assets/screenshot-voice-captions.png" alt="Chute Voice and Live Captions Settings" width="820" />
</p>

---

## 🚀 Features

### ⚡ 3-Way Speed-of-Thought Mode Selector
Switch execution methods instantaneously in the sentence “It looks at …” (menu button) or with **`Ctrl/Cmd+Shift+M`**:
| Mode | How It Works | Best For |
|---|---|---|
| **Hybrid Turbo** *(Default)* | Speculatively inspects the OS Accessibility Tree while streaming adaptive screen frames when visual context is needed. | Fastest accuracy across browsers, IDEs, and desktop apps. |
| **Live Stream** | Continuous visual frame context + voice barge-in + live on-screen AI cursor and annotations. | Hands-free voice collaboration, visual dashboards, and canvases. |
| **Fast-Path (A11y / Local)** | Skips video encoding entirely — operates strictly on structured OS UI trees for sub-second dispatch. | Instant navigation, low bandwidth, and local Ollama privacy mode. |

### 🧠 Autonomous Actor–Verifier Steering Loop
- Runs multi-step **Observe → Plan → Act → Re-Observe** cycles (up to 12 configurable steps).
- A **separate Supervisor/Verifier model** automatically checks the updated screen whenever the primary model claims to be done — if your goal isn't achieved yet, it steers the primary model with concrete next instructions until the outcome is verified (`✓ Verified`).

### 🤖 Best AI Providers & Models (Honest Guide)

> [!IMPORTANT]
> **Reality Check on Free AI Providers:** Chute ships with free cloud failover tiers so anyone can try it for \$0, **but free providers noticeably hurt the day-to-day experience.** Multi-step computer use fires screenshots and accessibility trees back-to-back, which quickly hits free-tier `HTTP 429` rate limits, triggers 5–20s+ queue latency per step, and forces mid-task failovers that lose context or fail clicks. **If you want Chute to feel genuinely fast and reliable (like Skydive), use a paid API key, an OpenCode Go subscription, or a local GPU model.**

| Provider | Recommended Model(s) | Experience & Reliability | Honest Trade-off |
|---|---|---|---|
| **Anthropic (Paid API)** | `claude-sonnet-4` / `claude-opus-4` | **Best overall** for GUI, browser & multi-step reasoning | Paid per token, but fewest wasted steps & misclicks |
| **OpenAI (Paid API)** | `gpt-4.1` / `gpt-4o` | **Snappiest** strict JSON + fast low-latency vision | Paid per token; ultra-consistent tool & schema compliance |
| **OpenCode Go (Subscription)** | `deepseek-v4.1-flash`, `claude-haiku-5-5`, `gpt-6-luna`, `kimi-k3.1-pro` | **Best value** — 30+ frontier models under one subscription | Far more reliable than free tiers without per-request 429 walls |
| **Google Gemini (Paid / Billing)** | `gemini-2.5-pro` / `gemini-3-flash-preview` | **Strong vision & huge context** once off free-tier quotas | Cheap & fast on paid tier; free tier throttles aggressively |
| **Local Ollama (GPU / Apple Silicon)** | `qwen2.5vl:7b` (Hybrid) / `qwen2.5:14b` (Fast-Path) | **Free, private, zero rate limits** | Needs 16GB+ Apple Silicon or dedicated GPU; slow on CPU-only |
| **Free Cloud Tiers** *(Gemini Free, Groq Free, OpenRouter `:free`, GitHub Models)* | Auto-chained via Failover | **Testing & quick single-step tasks only** | Frequent `429` limits, long latency spikes & vision caps hurt multi-step flows |

### 🔁 User-Definable Pro & Free-Model Failover Chain
- **Auto-Populated Model Dropdowns & Live Health Checks**: Pick models directly from each provider's live `/models` catalog, click **Test** to measure latency, view live health pills (`Healthy`, `Cooldown`, `Degraded`), and click **Use this model first**.
- **Built-in Multi-Protocol OpenCode Go & Zen Support**: Automatically routes `chat-completions`, Anthropic `messages`, and OpenAI `responses` models with session-sticky headers (`x-opencode-session`).
- **Default Free Fallback Order** (when no paid/sub key is configured): Google Gemini Free → Groq Free → GitHub Models → OpenRouter `:free` → Local Ollama → Chute Instant Heuristic.
- One-click **`Get Key ↗`** buttons inside Settings open each provider's exact API key page, and keys are encrypted locally in your OS keychain (`safeStorage`).

### 🎯 App Learning, Skills System & Cloudflare D1 Skill Hub
- **Built-in Starter Skills**: Ships with ready-to-use UI & shortcut skills for **Logic Pro (macOS)**, **Final Cut Pro (macOS)**, **Browser & Simple Games** (with `drag` and sustained `key_hold` actions), and **Web Reader & Document Saver**.
- **Learn Active App**: Click **Learn & Save Skill** under **Settings → Skills** to inspect any open desktop app's UI tree & screen and synthesize a reusable skill automatically.
- **Community Skill Hub (`https://skills.chute.omnisyncfi.nl`)**: Export/Import portable Skill JSON, share learned skills to the Cloudflare Workers + D1 community hub, and browse/1-click install community skills right inside Chute.

### 🧭 Live Mid-Flight Steering, Save-to-Document & Persistent Memory
- **Steer Without Interrupting Flow**: While Chute is actively running, click **Add a note** — press **Enter** to apply it on the next step, or click **Change now** to redirect immediately.
- **Read Screen & Save to Document**: Ask Chute to visit a site, summarize what's visible, and write clean `.md`, `.txt`, or `.json` files straight to `~/Documents/Chute/` (`save_document` + `clipboard_write`).
- **Persistent Memory**: SQLite-backed memory (`preference`, `fact`, `app-note`, `workflow`) editable in **Knowledge → Memory** and automatically injected into every session.

### ⏰ Later, Again, or When Something Happens
- **Plain sentences**: "remind me to call Tom in an hour", "ask me how I feel every day at 20:00", "shut down my computer when nothing has happened for 30 minutes", "when a file arrives in Downloads, rename it". Timers and reminders start at once and need no model.
- **You see it first**: anything that clicks, types, opens or switches off is shown as a sentence you can change, and starts after one yes. Paying and deleting for good are asked every time.
- **Out of your way**: automations wait until you have not touched the computer for 20 seconds, and never interrupt a task of yours. Type or say something else while one is working and it stops for you. Shutdown counts down for a minute and any key or movement stops it.
- Chute has to be running for this. New email cannot start an automation yet.

### 🔐 Accounts (Preview)

- **A vault for your logins, codes and notes**: type `passwords` in the bar. One master password, a recovery code for on paper, AES-256-GCM on your own computer. No model sees any of it, and nothing is sent to us.
- **Bring your logins in, or take them along**: Chrome, Edge, Brave, Firefox, Apple Passwords, 1Password, Bitwarden, LastPass, Dashlane, Proton Pass, KeePass (XML) and the FIDO exchange format. Chute shows what is new or different before anything changes.
- **Looks after them**: strong new passwords, one-time codes, old passwords kept, weak and reused ones listed, and a leak check that sends five characters of a fingerprint and only when you ask.
- **Makes accounts for you**: keep identities such as Personal and Work in the vault, open a sign-up page and say "make an account for me". Chute shows what the site gets, makes a strong password, fills in the form, and confirms with the code or link from your mailbox, or a code from Messages on a Mac. Robot checks, payment details and drop-down lists stay with you.
- **Signs in for you**: on websites in Chrome, Edge, Firefox, Brave, Opera and Vivaldi, and in signed apps. It asks the first time; choose *Always here* to skip that. The model can only say "sign in here", never which password or where.
- Chute never fills in a password on a page that is not secure or belongs to another site. Robot checks, passkeys and administrator prompts stay with you. On Linux it needs X11. It has not been tried on a Mac yet.
- The vault has not been checked by an outside expert, so keep your logins in another place too.

### 💬 Stylish Live Captions, Realistic TTS, Verbosity & Full History
- Direct textual answers (e.g., analytics visits, dashboard summaries, saved file paths) appear in a frosted-glass **Live Captions** pill at the bottom of your screen.
- Configurable natural conversation voice pipeline with **10 TTS engines** (Edge Neural v2, Groq Orpheus, Gemini TTS, ElevenLabs Flash v2.5, Cartesia Sonic 2, Deepgram Aura 2, OpenAI `gpt-4o-mini-tts`, local Kokoro-82M, local ultra-light Piper, and OS System Voices), **sentence-chunked streaming**, **live mic VAD barge-in**, **hands-free conversation mode**, and **Whisper STT** (Web Speech / Groq / OpenAI / Local).
- **Ultrawide & HiDPI Precision Browsing**: Deep Windows browser UIA indexing, active URL extraction, automatic `image`/`norm1000` coordinate scaling, A11y label snapping, stuck-loop detection, and a built-in Universal Web & Dashboard Navigator skill.
- **MCP Server & Client**: Control Chute remotely over MCP or connect external MCP servers directly inside Settings.
- **One bar, one orb**: a single bar at the top of the screen, or wherever you drag it, that rolls up into an animated orb (eight styles) and unrolls again when you click it or when Chute has a question.
- **Acts while the model answers**: the first click happens as soon as the model has written it, not when the whole answer is in.
- **Asks first**: sending, publishing, paying and deleting need your approval, and you can edit the text before it goes out.
- **Undo and shortcuts**: undo the last run where possible, or save it under a name and run it again by saying that name.
- **Verbosity Levels & Full History Trace**: Choose how much you see while Chute works, and open any past task under **Activity** to read what it did in plain words — with **Run again**, **Edit first**, and **Delete**.

---

## 📦 Download & Releases

Prebuilt installers for **Windows**, **macOS**, and **Linux** are automatically built via GitHub Actions and published on the [**Releases Page**](https://github.com/RJ-14/chute/releases):

| Platform | Artifacts | Requirements / Notes |
|---|---|---|
| **Windows** | `Chute-*-win-x64.exe` (NSIS Installer & Portable) | Windows 10/11 (x64). Uses native Win32 `EnumWindows` + `UIAutomation`. |
| **macOS** | `Chute-*-mac-*.dmg` / `.zip` | macOS 13+. Not signed by Apple (see Gatekeeper note below). Grant **Accessibility** & **Screen Recording** permissions in System Settings. |
| **Linux** | `Chute-*-linux-x86_64.AppImage` / `.deb` | X11 (`xdotool`) or Wayland (`ydotool`), with `python3-gi` and `gir1.2-atspi-2.0` to read what is in a window. Chute turns on the desktop's accessibility setting; restart a browser that was already open once, so that it shows its pages. |

> [!TIP]
> **macOS Gatekeeper ("App is damaged and can't be opened"):** Because this experimental alpha build is not signed by Apple, macOS may flag `Chute.app` as damaged/broken on first launch. After dragging Chute to `/Applications`, clear the quarantine flag in Terminal:
> ```bash
> xattr -cr /Applications/Chute.app
> ```

---

## 🛠️ Building From Source

### 1. Prerequisites

- **Node.js** `24` or `26` (LTS)
- **pnpm** `10+` (`npm install -g pnpm` or `corepack enable`)
- **Git**

**OS-Specific Runtime Tools (for `LIVE` OS Control):**
- **Windows**: None required — uses built-in Win32 + `.NET UIAutomation` out of the box.
- **macOS**: Xcode Command Line Tools (`xcode-select --install`). Grant **Accessibility** and **Screen Recording** permissions to your terminal / Chute in *System Settings → Privacy & Security*.
- **Linux**:
  ```bash
  # X11
  sudo apt install xdotool xclip x11-utils libgtk-3-bin python3-gi gir1.2-atspi-2.0
  # Wayland (instead of xdotool)
  sudo apt install ydotool wl-clipboard libgtk-3-bin python3-gi gir1.2-atspi-2.0
  ```

### 2. Clone & Install

```bash
git clone https://github.com/RJ-14/chute.git
cd chute
pnpm install
```

> [!NOTE]
> On Node.js v26+, if `electron` postinstall extraction is skipped by your package manager, `pnpm dev` automatically runs `scripts/ensure-electron.mjs` to repair the Electron binary on first launch.

### 3. Verify & Run in Development Mode

```bash
# Optional: run strict TypeScript checks and all unit/UI tests
pnpm typecheck
pnpm test

# Launch Vite renderer + Electron desktop app (HUD + Transparent Overlay)
pnpm dev
```

### 4. Build Production Installers Yourself

Compile the production bundles (`dist-main/` and `dist-renderer/`) and package native installers into `release/`:

```bash
# Build production bundles only
pnpm build

# Package for Windows (.exe NSIS installer + portable .exe)
pnpm package:win

# Package for macOS (.dmg + .zip — run on macOS)
CSC_IDENTITY_AUTO_DISCOVERY=false pnpm package:mac

# Package for Linux (.AppImage + .deb — run on Linux)
pnpm package:linux

# Unpacked directory build (fast smoke test on current OS)
pnpm package:dir
```

Generated installers are written to the `release/` directory.

### 5. Optional: Local AI & Local Realistic TTS Setup

- **Local AI Models (Free & Offline)**: Install [Ollama](https://ollama.com/download), start it (`ollama serve`), then open **Settings → Local AI** inside Chute to download and activate models like `qwen2.5vl:3b` or `qwen2.5:7b` with one click.
- **Local Neural TTS (Free & Offline)**: Run any OpenAI-compatible local TTS server (such as [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI)) on `http://localhost:8880/v1`, then select **Kokoro / Local TTS** under **Settings → Voice & Captions**.

### All Available Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Start Vite renderer + Electron desktop app (HUD + Transparent Overlay) |
| `pnpm typecheck` | Strict TypeScript verification across renderer, preload, and main |
| `pnpm test` | Run all unit, functional, parity, security and UI tests |
| `pnpm test:functional` | Run only the functional suite (six tiers of increasing difficulty) |
| `CHUTE_LIVE=1 pnpm test:live` | Operate a real window, then the packaged app, on this computer (takes over mouse and keyboard; run `pnpm package:dir` first) |
| `pnpm release:mac v0.7.0` | On a Mac, after GitHub made the draft release: test, build and add the Mac app, then make the release public |
| `pnpm build:website` | Write the website from `website/src/` into `website/public/` |
| `pnpm build` | Compile production main + renderer bundles |
| `pnpm package:win` / `mac` / `linux` | Build native platform installers via `electron-builder` |
| `pnpm package:dir` | Build an unpacked app directory in `release/` |

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl/Cmd + Shift + Space` | Summon / focus Chute |
| `Ctrl/Cmd + Shift + M` | Cycle execution mode (`Hybrid` → `Live Stream` → `Fast-Path`) |
| `Esc` / `Ctrl/Cmd + Shift + Esc` | **Instant Panic Stop** — aborts AI streams, actions, and speech |

---

## 🛡️ Safety & Privacy

- Starts in **`DRY-RUN`** preview mode by default (click **Preview only** in the bar to let Chute click and type).
- Built-in **Safety Guardrails** block destructive shell commands and high-impact system hotkeys.
- All API keys are encrypted locally using your OS keychain (`Windows DPAPI` / `macOS Keychain` / `Linux Secret Service`).
- See [SECURITY.md](SECURITY.md) for full details.

---

## 🎵 Check Out My Other Project: [OmniSyncFi](https://omnisyncfi.nl/?utm_source=chute_github&utm_medium=referral&utm_campaign=crosspromo)

> **Every floor, one beat.**  
> Play your PC, Mac, turntable, TV, or local FLAC queue through every speaker in the house, perfectly in time — controlled from your desk or iPhone. Includes LR4 crossovers, EQ, and mic calibration. Made in the Netherlands.  
> 👉 **[Explore OmniSyncFi →](https://omnisyncfi.nl/?utm_source=chute_github&utm_medium=referral&utm_campaign=crosspromo)**

---

## 📄 License

Licensed under the [MIT License](LICENSE).
