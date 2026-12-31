# Browsing speed: audit, proposal, and what shipped

Goal (Robert, 2026-12-31): *"Chute should be really good at browsing and for
most tasks faster than a human and for browsing we should start to upgrade the
browsing engine to speed up browsing tasks that reduce bottlenecks."*

A human browsing task is mostly: know the URL, type it, wait for the page,
scan, click the obvious thing. Chute's equivalent loop
(`src/main/engine/orchestrator.ts`, step loop) is:

```
observe (fingerprint + a11y inspect + screenshot) -> model round trip
  -> streamed actions -> settle wait -> observe -> model -> ...
```

Every extra step therefore costs one model round trip plus one observe plus
one settle. The audit below ranks where that time actually goes. Line numbers
are from `main` @ `7aad7ac` unless noted.

## What was already fast (keep)

- Actions stream: they execute while the model is still writing
  (`onAction` lane in the orchestrator), and the prompt tells the model to
  batch predictable actions and finish with `done: true` on the final actions.
- Thinking is off/low by default and only raised after a failure, verifier
  steering, or a close-up (`quick: !req.careful` in `ai/providers.ts`).
- Settle waits are fingerprint-based, not fixed sleeps (`engine/settle.ts`).
- The verifier only runs when the actor claims success without having seen
  the result, and is skipped for self-evident goals.
- Native helpers are long-lived processes; no per-action interpreter startup
  (`os/workerClient.ts`).
- `fetch_url`, `open_url`, keyboard-first guidance, learner recall of past
  successful steps, and a no-screenshot fast-path mode already exist.

## Bottlenecks, ranked

### 1. Model round trips per task (dominant cost)

Each step is a full model call. Anything that makes the model take an extra
step — a control missing from the prompt, a half-loaded page, a click that
missed — costs seconds, dwarfing every local optimization below. The levers
are: better first-step context (right nodes, right URL), batching, and
deterministic shortcuts that skip the model entirely for literal commands
("open example.com", "search X on Y"). The prompt already pushes batching;
there is no deterministic pre-model router for browsing commands yet.

### 2. Settle waits on busy pages (fixed in this change)

`settle.ts` waited for 350 ms of fingerprint *stability* after a page load,
up to 3,000 ms. Pages with spinners, ads, live counters or a ticking clock
never go quiet, so those navigations burned the full 3 s before the next
observe. Clicks had the same shape at 1,200 ms max.

### 3. Observe cost per step

- A11y inspect budget is 350–400 ms (`os/macos.ts:40`, `os/windows.ts:71`,
  `os/linux.ts:96`); a big browser tree uses most of it, every step.
- Hybrid mode also captures a 1600 px-wide JPEG (quality 70;
  `os/screenGeometry.ts:12`, `index.ts` `takeShot`) and sends **both** the
  screenshot and the node list to the model, every step.
- `observe()` awaited the fingerprint before even starting the inspect.
- The screenshot shield check (`shield.areas()`, a native window-list call)
  ran serially before the capture and again after it.
- All native ops share one helper process per platform, so "parallel"
  observe reads still queue inside the helper.

### 4. Prompt size per step

- System prompt ≈ 8.5k chars (~2.1k tokens; stable per platform, so
  provider prompt caching can help where supported).
- UI nodes: up to 90 rows serialized every step (~4k chars), in native
  rank order, including duplicates and static text.
- Plus up to 12 memories, active skill texts, up to 28 MCP tool lines
  (`ai/providers.ts:520`), and up to 60 previous steps
  (`MOST_PREVIOUS_STEPS`, `ai/providers.ts:617`) — resent in full each step.

### 5. fetch_url downloaded whole pages to keep 2,600 characters

`fetchReadableUrl` did `res.text()` on the entire body, then regex-cleaned
all of it, to extract at most 2,000 chars + 12 links. Multi-megabyte pages
paid full download + cleanup, with no caching across steps.

### 6. Perception ceiling: OS a11y + screenshot vs DOM/CDP

The native walk caps at 90 nodes (collecting 270, actionable first;
`native/macos/main.swift:239`, `native/windows/worker.ps1:248`,
`native/linux/helper.py:319`). On dense web apps the needed control is
often beyond the cap or below the fold, forcing scroll-and-retry steps.
A DOM-native channel (CDP against the user's real browser, or a browser
extension bridge) would give the full page structure, exact element
handles, load-state events instead of fingerprint polling, and
fill/click without coordinates. It is also the biggest change here:
browser-vendor differences, profile/permission UX, and keeping the
existing rules/approvals/shield semantics identical on a new channel.

## Implemented in this change

| Change | Where | Expected effect |
|---|---|---|
| Settle busy cap: return 900 ms after first change on page load (500 ms click, 250 ms input) even if still changing; stability windows 350→200 / 120→80 / 60→40 ms; poll 30→20 ms; page max 3,000→2,200 ms | `engine/settle.ts` | Busy-page navigation settle ~3.0 s → ~0.95 s (measured in tests); ordinary click settle ~40 ms sooner |
| Inspect starts concurrently with fingerprint in a11y modes | `engine/orchestrator.ts` `observe()` | Removes fingerprint latency from the observe critical path |
| Shield before-check runs alongside capture (before/after union kept) | `index.ts` `captureScreen` | One native window-list round trip off the serial path per screenshot |
| Prompt node selection: dedupe, cap 90→72, keep focused / goal-matching / unblocking controls, drop static text first | `ai/promptNodes.ts`, `ai/providers.ts` | ~20% smaller node block on full pages; less noise for the model |
| fetch_url: streaming body cap (512 KB), 5-minute result cache (32 entries), extraction moved to its own module | `engine/fetchPage.ts` | Huge pages stop downloading early; repeat reads are free |
| Prompt: fetch-first for read-only public info, direct search/deep-link URLs, batched address-bar navigation | `ai/prompts.ts` | Fewer steps on read/search tasks (model-dependent) |
| Per-step timing now records screenshot bytes + node count | `shared/types.ts`, orchestrator | Makes the next round measurable from telemetry |

Safety is unchanged: rules, approvals, shield blackout (including the
before/after race coverage), redirect-to-local-network refusal, and
permission checks all run exactly as before; the fetch cache sits *behind*
those checks, and node selection only shrinks the prompt — element-id
resolution still uses the full snapshot.

Tests: `tests/browsing-speed.test.ts` (settle timing incl. busy page,
node selection, fetch cap/cache). Measured: busy-page settle returns in
~0.93 s instead of the 3 s budget; node block shrinks >15% on a synthetic
full snapshot; repeat fetch = 1 network call. End-to-end browsing speed
on a real machine/model was **not** measured here — the per-step timing
fields above are how to measure it (observe/model/settle split already
existed; screenshot/node sizes are new).

## Needs Robert's decision / bigger work

1. **CDP/DOM-native browsing channel** for the user's real browser
   (biggest ceiling raise; also the biggest risk/UX surface). Alternative:
   a small browser extension that reports DOM/a11y + load events and takes
   element-handle actions, reusing the same rules engine.
2. **Adaptive screenshot policy**: skip or shrink the screenshot (1600→1280
   px, or a11y-only) when the node list is rich and the last step worked;
   escalate to full vision on failure/look_closer. Saves vision tokens and
   upload time per step; trades some visual grounding.
3. **Deterministic browsing shortcuts, full version**: the hint form shipped
   (below); the bigger step is executing literal open/search commands and
   replaying learned step sequences *without* a model call when the screen
   fingerprint matches the learned one. Needs a decision because it bypasses
   the model loop (rules/approvals must still run).
4. **Prompt diet**: send memories/skills/MCP tools only when relevant or
   changed; summarize previous steps instead of resending up to 60.
5. **Parallel native helpers** (separate read vs input worker) so inspect,
   capture and fingerprint truly overlap instead of queueing in one helper.
6. **Benchmark harness**: scripted browsing tasks against local fixture
   pages with a mock/real model, reporting steps, round trips and
   observe/model/settle split per task — so "faster than a human" becomes
   a number we can regression-test.


## Classical + AI techniques, paired

The rule: classical techniques remove work from the model entirely; AI
techniques make the model steps that remain faster and better. Neither alone
gets to "faster than a human" — deterministic paths win on known ground,
the model wins on novel ground.

| Classical (removes model work) | AI-specific (speeds what remains) | Status |
|---|---|---|
| Direct URL / search-template shortcuts (`engine/browseShortcuts.ts`): "search X on youtube", literal addresses map to one `open_url` | Model still decides and can ignore the hint; rules/approvals unchanged | Shipped as a seeded hint; model-free execution is decision #3 above |
| Keyboard-first navigation (batched address-bar sequence in the prompt) | Action batching + streaming execution while the model writes; `done:true` with final actions | Already present, prompt strengthened |
| a11y structure pruning/dedupe before serialization (`ai/promptNodes.ts`) | Semantic ranking: goal-word, focused and unblocking controls survive the cap; static text drops first | Shipped |
| HTTP result cache + streaming body cap (`engine/fetchPage.ts`) | fetch-first routing for read-only questions instead of visual browsing | Shipped |
| Settle timing: fingerprint stability + busy cap (`engine/settle.ts`) | Thinking off/low by default, raised only after failure/verifier/close-up (confidence-based escalation) | Shipped / already present |
| Parallel reads: inspect ∥ fingerprint, shield check ∥ capture | Smaller prompt per step (node cap 72) = fewer input tokens every round trip | Shipped |
| Learned site/task playbooks + element memory (learner recall) | Verifier only when the goal is not self-evident | Already present |
| Snapshot diffing (send only changed nodes) | Snapshot token reduction | Proposed: needs element-id stability design |
| Cookie-banner / pagination / form heuristics | Semantic element ranking already keeps accept/close/next controls in the prompt | Ranking shipped; auto-clicking consent deliberately **not** done — consent is the user's call |
| Prefetch/speculative loading, asset blocking | Speculative/parallel model calls, small-model routing for easy steps | Proposed: needs CDP/DOM channel (decision #1) and provider routing design |
| DOM parsing via CDP/extension | Confidence-based escalation to vision/large model only when DOM confidence is low | Decision #1/#2 |

## Control visibility + handover

While Chute controls the PC it says so persistently: a screen border/glow
plus a top-center pill — "Chute is controlling this PC · Esc stops" —
alongside the existing AI cursor (`renderer/overlay/OverlayApp.tsx`,
`OverlayState.control`). The overlay is click-through, so the actionable
buttons live in the HUD bar (`renderer/hud/CommandRow.tsx`); the overlay
mirrors the same words where the user is looking.

Handover (per Robert's correction — input alone never pauses Chute; only
the explicit button does):

1. **User moves the mouse / presses a key while Chute controls → Chute
   keeps working and warns.** Amber border + banner: "I'm working — leave
   me alone, or take back control", with a **Take back control** button in
   the Chute bar. Continued input only refreshes the warning (no spam, no
   escalation to a pause); once the user leaves the mouse/keyboard alone
   for 5 s the warning fades back to the controlling pill. Guard against a
   fight: Chute never pauses on input alone, but it also never hides the
   conflict — the warning stays up while input continues, and the user's
   cursor is never fought over beyond Chute's already-planned actions,
   each of which re-checks control at the gate below.
2. **Only clicking "Take back control" pauses Chute**, and the pause is
   scoped to *interfering* work. The notice flips to "You have control —
   Chute paused anything that would interfere" with a **Give Chute back
   control** button; clicking it is the notice and consent in one, and is
   the only path back — Chute never silently retakes the mouse/keyboard.
3. **Background work is asked about, not assumed.** On take-control Chute
   asks: "Should it keep working in the background on things that won't
   interfere with you?" (**Work in background** / **Not now**). Until the
   user agrees, no background work runs either. If they agree, Chute may
   think/plan, `fetch_url`, read, analyse, and save documents without
   opening them — without looking at the user's screen (no screenshot or
   accessibility observe in background mode) — while interfering actions
   keep waiting. **Stop background work** revokes it. The model is told
   about each control change on its next step.
4. **Interfering vs background classification** (`classifyAction` in
   `engine/controlHandover.ts`, gated in the orchestrator step loop and in
   `perform`): interfering = move/click/drag/type/hotkey/key_hold/scroll,
   focus_window, open_url, open_file, clipboard_write, annotate,
   highlight_element, look_closer, speak, automate, power, sign_in,
   sign_up, play_2048, save_document with `openAfterSave`, and MCP calls
   whose tool name does not clearly say read-only
   (get/list/search/read/fetch/lookup/query/find/check/describe/view/show).
   Background = fetch_url, remember, wait, save_document without opening,
   clearly read-only MCP calls. Unknown actions default to interfering.
   An action already executing when the user takes control finishes
   atomically; the next one waits.
5. **Solicited input bypasses all of it.** When Chute itself asked
   (question, approval, sign-in, captcha — `waitForUserAnswer`), user
   input is expected: no warning, no takeover prompt, Chute continues
   after the answer.
6. Esc/panic stop works from every state: plain Esc while Chute controls
   (including warned), Cmd/Ctrl+Shift+Esc always. While the user has
   control, plain Esc and the input watcher are released back to them.

Detection (`main/index.ts` `watchUserInput`): while Chute controls the PC
the host polls cursor position + OS idle time every 200 ms and compares
against Chute's own last input (reported in `aroundInput`); cursor
movement after a 600 ms quiet window, or an idle-timer reset after 1.5 s
of Chute silence (a key), counts as interference (`UserInputWatcher`,
unit-tested). This needs **on-device verification**: synthetic input
resets the idle timer on some platforms, and apps that move the cursor
themselves could false-positive — the failure mode is now only a warning
banner, never a pause or a fight.

Tests: `tests/control-handover.test.ts` covers the state machine (input
warns without pausing, warning refresh/fade, explicit take-control pauses
interfering only, background ask/allow/decline/stop, give-back resumes,
solicited bypass, Esc from every state), the action classification, the
input watcher, and the shortcut parser.
