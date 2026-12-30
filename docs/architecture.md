# Chute — Architecture & Design Specification

> **Chute** is a cross-platform (Windows, macOS, Linux) real-time computer-use desktop assistant inspired by OpenAI's Skydive, engineered for **speed of thought** with a live **Mode Selector** to switch between execution strategies on the fly.

---

## 1. Technology Stack (Chosen for Cross-Platform Parity & Speed)

| Layer | Technology | Rationale |
|---|---|---|
| **Desktop Shell** | Electron 35 + TypeScript | Unified Windows, macOS, and Linux support; native `desktopCapturer`, click-through transparent overlay windows, global hotkeys, and OS keychain (`safeStorage`). |
| **Frontend UI** | React 19 + Vite + Tailwind CSS + Zustand | Sub-frame reactive HUD, GPU-accelerated overlay canvas for AI cursor & live annotations, minimal bundle footprint. |
| **Local Persistence** | SQLite (via `sql.js` / WAL-backed local DB) | Zero native C++ rebuild friction across Win/Mac/Linux; stores sessions, action audit trails, latency metrics, user preferences, and custom macros. |
| **OS Automation & A11y Bridge** | Persistent Local OS Drivers (`OSDriver` interface) | **Windows**: persistent PowerShell/.NET Win32 `SendInput` + `System.Windows.Automation` UIA tree worker (<15ms/action). **macOS**: persistent JXA/AppleScript + AXUIElement/CGEvent bridge. **Linux**: `xdotool`/`ydotool` + AT-SPI2 bridge. **Mock**: safe dry-run driver for testing. |
| **Realtime AI & Multimodal** | Provider-agnostic `AIProvider` layer | **Gemini Live** (WebSocket raw audio + video frames + tool calling), **OpenAI Realtime / Responses**, **Anthropic Computer Use**, and **Local OpenAI-Compatible (Ollama/vLLM)** for ultra-fast local routing. |
| **Testing & Packaging** | Vitest + Playwright + `electron-builder` | Unit, IPC contract, and E2E UI tests; builds `.exe` (NSIS), `.dmg`, and `.AppImage`/`.deb`. |

---

## 2. Speed-of-Thought Execution Modes (Mode Selector)

Users can switch modes instantaneously via the floating HUD pill or global hotkey (`Ctrl+Shift+M` / `Cmd+Shift+M`):

| Mode | ID | How It Works | Best For |
|---|---|---|---|
| **Hybrid Turbo** *(Default)* | `hybrid` | Speculatively reads the OS Accessibility Tree on trigger (<20ms) and streams adaptive-FPS screen deltas + live voice/text. Routes structured UI actions via exact element bounding boxes and falls back to vision coordinates for canvases/images. | Maximum speed + accuracy across all desktop apps. |
| **Live Stream (Skydive)** | `live-stream` | Continuous WebSocket streaming of live desktop video frames (1–5 FPS adaptive) + raw PCM audio with real-time barge-in interruption, spoken replies, visual coordinate clicking, and live screen annotations. | Hands-free voice collaboration, visual tasks, design tools, games/canvases. |
| **Fast-Path (A11y / Local)** | `fast-path` | Zero-video-encoding path: sends only the pruned active-window accessibility tree + user intent to a fast text/tool-calling model (cloud or local Ollama). Sub-second keyboard-first dispatch. | Instant navigation, text apps, low bandwidth, local/private workflows. |

---

## 3. Database Schema (Local SQLite)

```mermaid
erDiagram
    SESSIONS ||--o{ INTERACTIONS : contains
    INTERACTIONS ||--o{ ACTIONS : triggers
    SESSIONS ||--o{ METRICS : records

    SESSIONS {
        text id PK
        text title
        text mode
        text provider
        integer created_at
        integer updated_at
    }

    INTERACTIONS {
        text id PK
        text session_id FK
        text role
        text content
        text mode_used
        integer latency_ms
        integer created_at
    }

    ACTIONS {
        text id PK
        text interaction_id FK
        text type
        text payload_json
        text status
        integer duration_ms
        text error
        integer created_at
    }

    METRICS {
        text id PK
        text session_id FK
        text mode
        integer ttfa_ms
        integer total_ms
        integer tokens_est
        integer created_at
    }

    SETTINGS {
        text key PK
        text value_json
        integer updated_at
    }
```

- **Indexing strategy**:
  - `idx_interactions_session_created (session_id, created_at DESC)`
  - `idx_actions_interaction (interaction_id, created_at ASC)`
  - `idx_metrics_mode_created (mode, created_at DESC)`

---

## 4. Service & IPC Architecture

```mermaid
flowchart LR
    subgraph Renderer["Renderer Windows (React + Zustand)"]
        HUD["Floating HUD Window\n(Mode Selector, Voice/Text Input, Latency Meter)"]
        OVL["Transparent Fullscreen Overlay\n(AI Cursor, Highlights, Annotations)"]
        SET["Settings & History Drawer"]
    end

    subgraph Main["Electron Main Process (Typed IPC)"]
        ORCH["SessionOrchestrator\n(State Machine + Interrupt/Barge-In)"]
        MODE["ModeRouter\n(Hybrid | LiveStream | FastPath)"]
        CAP["ScreenCaptureService\n(Adaptive FPS + Delta Hash)"]
        AI["AIProviderRegistry\n(Gemini Live | OpenAI | Anthropic | Ollama | Demo)"]
        OS["OSDriverManager\n(Win32/UIA | macOS AX | Linux AT-SPI | DryRun)"]
        DB["LocalStore (SQLite)"]
        SEC["SecretVault (safeStorage)"]
    end

    HUD <-->|Typed IPC| ORCH
    OVL <---|Push Events| ORCH
    SET <-->|Typed IPC| DB
    SET <-->|Typed IPC| SEC
    ORCH --> MODE
    MODE --> CAP
    MODE --> AI
    MODE --> OS
    ORCH --> DB
```

### Typed IPC Contract (`src/shared/ipc.ts`)
- `session:send` — Submit text/voice transcript in the active mode (`{ sessionId?, prompt, mode, dryRun? }`)
- `session:interrupt` — Immediately abort in-flight model stream & pending OS actions (barge-in / panic stop)
- `mode:set` / `mode:get` — Switch between `hybrid`, `live-stream`, and `fast-path`
- `provider:list` / `provider:configure` — Configure provider & securely save API key
- `os:inspect-tree` — Capture current focused window Accessibility Tree snapshot
- `os:capabilities` — Report OS platform, permissions, and active driver
- `overlay:update` (Main -> Overlay push) — Render AI cursor, highlight box, arrow, or callout label
- `session:event` (Main -> HUD push) — Stream status (`listening`, `thinking`, `acting`, `speaking`, `interrupted`, `idle`), partial transcripts, executed actions, and sub-second latency telemetry
- `history:list` / `metrics:summary` — Query SQLite session history and per-mode latency benchmarks

---

## 5. Human-in-the-Loop Safety & Security Model

1. **Instant Interrupt (`Escape` or voice barge-in)**: Immediately cancels the `AbortController` on the AI stream, clears the action queue, and hides the AI cursor.
2. **Levels and Permissions** (`src/shared/permissions.ts`, `src/main/permissions/`): `Permissions.check` is asked before every action, next to the app rules in `RuleBook`. `needs.ts` works out which files, features and devices an action touches, `paths.ts` where a path really leads, and `decideNeed` weighs the user's rules and the level. God mode lives in memory only and counts for the user's own task (`forUser`), never for automations or other programs.
3. **Dry-Run / Simulation Mode**: Lets users preview AI cursor movements and annotations on screen without dispatching real OS clicks/keystrokes.
4. **Secret Isolation**: Renderer has `contextIsolation: true`, `nodeIntegration: false`, and strict preload bridge. API keys never leave Main process memory/keychain.

---

## 6. Automations (`src/main/automation/`, `src/shared/automation.ts`)

`AutomationService` is the only entrance. `Scheduler` compares the clock with the list once a second and stores every start on disk before it happens, so a shutdown cannot repeat after a restart. `Signals` watches idle time, apps, files, power and network, and only what an automation needs. `Runner` does the steps, one automation at a time, behind the user's own tasks; a run that waited more than an hour past its time is reported instead of done, and nothing can steer a running automation. Its tasks go through the same `SessionOrchestrator` and `RuleBook` as everything else. Models only fill in the structured `automate` action: dates are calculated by Chute, and anything that acts becomes a proposal the user has to accept. Answers to questions are in the `journal` table and reach a model only when the user's own words ask for them.

---

## 7. The vault (`src/main/identity/`, `src/shared/identity.ts`)

The user's logins live in `identities/identities.vault`, not in SQLite and apart from the API keys in `vault.json`. `process.ts` runs in an Electron utility process and is the only code that holds the key; `VaultClient` in the main process passes messages on and remembers only whether it is open. `serve.ts` is the whole protocol: no answer holds a stored password except `reveal`, which needs the master password again. Copying goes from the vault process through its own native helper to the clipboard.

- `seal.ts`: AES-256-GCM per item, bound to its number and version; scrypt (N=2^17, r=8, p=1) wraps the key once for the master password and once for the recovery code. Argon2 is not available in Electron 45.
- `vaultFile.ts`: written whole, then swapped; three copies back. A checksum finds accidental damage, the seals find changes on purpose; either way the newest whole copy opens, the file that did not open is kept apart, and the user is told until they have looked. A file that another program holds is waited for, never taken for damaged.
- `serve.ts`: locks after a set time without use, by the clock and by a counter nobody can set back, and at once on screen lock, sleep and quit. Passwords Chute makes are kept sealed for a month until they are in a login.
- `exchange/`: importers recognize a file by its content. The page never sees a path, and what was read stays in the vault process until the user has decided.
- `signIn.ts`: one sign-in, page by page: look (`identify`), match, ask, fill, look again. It sees views of logins without secrets. `match.ts` decides whether a login fits the site (public suffix list, `tldts`) or signed app; `serve.ts` asks it again before it fills anything in.
- `signUp.ts`: one new account, page by page, on the same base as signing in (`pages.ts`). `form.ts` reads what fields ask for, `confirm.ts` finds the code or link in mail (`mail.ts`, IMAP) or text messages (`texts.ts`, macOS). The login is kept before the form is sent, marked as not confirmed.
- `fill_secret` in the native helpers types for the vault process, which has a helper of its own. The ordinary `type` refuses a field that hides its text.
- `scrub.ts`: what was filled in is taken out of snapshots (`rules/shield.ts`), model and voice requests (`ai/wire.ts`) and results of pages and tools. When it does not answer within a second, the request is not sent. During filling there is no screenshot; afterwards password fields are painted black.
- While the accounts are on the screen, Chute's window is protected from capture; on Linux Chute then takes no screenshot. While the master password is asked for, the bar starts no task and takes no focus: what is typed may be that password.

## 8. Devices on the network (`src/main/network/`, `src/shared/network.ts`)

`NetworkService` keeps the list; `process.ts` runs in a utility process of its own and does the talking, so answers of strangers are read apart from the keys and the models.

- `addresses.ts`: `mayContact` is the one check before anything is sent: a private address of the network the computer is in, at most 1,024 of them, never through a VPN. `NetworkService.keep` applies it again to what comes back.
- `listen.ts`: Bonjour, UPnP and WS-Discovery. A UPnP description is only read from the device that announced it.
- `look.ts`: only on request. One knock on every address, then about 40 ports on the devices that are there. It reads greetings and page titles and signs in nowhere.
- A network is recognized by the hardware address of its router and is asked about first. A device is recognized by its own.
- `hostsOf` in `permissions/needs.ts` finds the device a link, path or tool goes to, so each device has a permission. `forTask` gives a model only the devices its task is about.

## 9. Extensions (`src/main/extensions/`, `src/shared/extensions.ts`)

A copy of Chute can hold one signed extension, in `resources/extension`. While developing, `CHUTE_EXTENSION_DIR` and `CHUTE_EXTENSION_KEY` (base64 of a raw Ed25519 public key) point to one of your own; `tests/live/extension` is a small example.

- `loader.ts` reads every file once, checks the signature over all of them, and then the manifest.
- `gate.ts` decides about each request. It holds the devices, the session, the pause, held buttons and open questions, and knows nothing about windows, so every rule has a test without Electron.
- `host.ts` and `page.ts` run it in a hidden sandboxed window on `chute-extension://app`. The preload has two functions: `chute.ask(request)` and `chute.on(listener)`.
- `sessionBar.ts` and `barWindow.ts` draw the bar and the question about a new device.
- `service.ts` turns it on and off, and starts it again after a crash, at most three times in ten minutes.

## 10. Frontend Component Architecture

- **`HudApp`** (Always-on-top compact floating bar, draggable, frameless):
  - `ModeSelectorPill` — 3-way segmented control (`Hybrid Turbo`, `Live Stream`, `Fast-Path`) with live latency badge
  - `CommandInputBar` — Push-to-talk mic button (Web Speech / PCM stream), instant text input, and red `Stop (Esc)` interrupt button
  - `LiveActionTicker` — Streaming action feed showing what Chute sees and is doing in real time
  - `SettingsModal` — Provider selection, API key entry, hotkey display, dry-run toggle, and latency dashboard by mode
- **`OverlayApp`** (Frameless, transparent, fullscreen, click-through):
  - `AiCursor` — Smooth spring-interpolated custom Chute cursor with action ripple on click
  - `AnnotationLayer` — SVG layer rendering glowing highlight boxes, callout labels, and directional arrows over target UI elements
  - `StatusBorder` — Subtle animated edge glow indicating when Chute is actively watching/controlling the screen
