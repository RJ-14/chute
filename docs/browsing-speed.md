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

## Round 2: the decided next steps

Decisions taken on the list above: CDP/extension gets a pros/cons write-up
first (below, no implementation yet); model-free execution, adaptive
screenshots, prompt diet + snapshot diffing, parallel native helpers and a
benchmark harness are implemented. All of it is reversible from the
"Browsing and control" settings, one switch per behaviour
(`deterministicShortcuts`, `screenshotPolicy`, `promptDiet`,
`snapshotDiff`, `fetchFirst`, `fetchCache`, `readWorkers`,
`controlIndicator`, `controlWarning`, `backgroundWork`), with the new
behaviour as the default, a "Restore defaults" preset, and a "Classic
behaviour" preset that sets every switch to its older value. Presets only
set the individual switches; each stays changeable on its own, and a
value already saved is never overwritten. None of it changes rules,
approvals, or shield, and the control switches cannot switch off Esc,
approvals, the take-back-control button, or the pause of interfering
work: `controlWarning` off only hides the warning, `controlIndicator:
subtle` only quiets the controlling border/label (warnings stay clear),
and `backgroundWork: always` still never touches mouse, keyboard or
windows. Changes count from the next step of a task, literal asks from
the next task, and `readWorkers` applies at once (a busy read worker is
retired when its last read finishes, never mid-read).

### Model-free execution, with retroactive context and intervention

`engine/deterministic.ts` runs deterministic sequences without a model
round trip, under these conditions:

- **Allowlist only.** Literal `open_url`/`fetch_url` to plain http(s) URLs
  (no credentials in the URL, no other schemes), scroll/move/focus, waits
  up to 5 s, navigation hotkeys (Tab, arrows, Ctrl+L/F, …), and clicks on
  plainly navigational controls ("Next", "Back", "Show more") addressed by
  stable element id. Everything else is denied to the deterministic path.
- **Sensitive steps always return to the model.** Submit/pay/send/delete/
  login labels, typing with Enter, `sign_in`/`sign_up`, power, clipboard,
  file saving/opening, MCP calls and automations stop the sequence
  *before* that step; the model and the approval flow handle them exactly
  as before.
- **Preconditions before every step** (URL, title, node presence, screen
  fingerprint for learned sequences). A mismatch escalates instead of
  guessing.
- **Retroactive context.** Every executed step is written into the run
  trajectory (`previousSteps`) with what ran, why it was safe to run, the
  outcome and the page/window it left behind. When the model next runs —
  because the sequence escalated, or because the task continues past it —
  it receives that full record. Yes: the model gets complete context on
  results, just afterwards instead of beforehand.
- **Intervention.** The model intervenes by construction at every stop
  point: sensitive step, precondition mismatch, blocked/failed action,
  budget exhaustion (8 steps / 15 s), or the user taking control. Esc
  aborts immediately. Escalation happens in the same step, so the model
  picks up with the record in hand and a fresh observe.
- **No guardrail bypass.** Each action still goes through the ordinary
  `perform()` pipeline: rules, permissions, approvals, shield and the
  control gate all run per action. The deterministic layer only decides
  whether a step needs a model, never whether it is allowed.

Wired up today: literal browsing asks ("open example.com", "search X on
youtube") execute directly and complete the ask with no model call at all
(the usual settle wait runs before completion is declared, so the
navigation has landed). If the action is blocked, the model takes over
with the record — in the same step when nothing ran, on a fresh observe
when part of a sequence already changed the screen. Learned sequences are *not* replayed yet: the learner
stores text steps, not structured actions with preconditions, so replay
needs a schema change in the learner first. The runner, classifier and
gates are ready for that; the stored format is the remaining work.

### Adaptive screenshots: try, and compare

`ai/screenshotPolicy.ts` decides per step in hybrid mode:

- Rich tree (≥40 named controls, or ≥20 with a goal-matching control):
  **no screenshot** — nodes carry exact coordinates.
- Usable tree (≥8): **small** screenshot, 1024 px, quality 60.
- Sparse/missing tree, no accessibility permission, or the previous step
  failed / verifier steered / close-up pending: **full** 1600 px.
- Live-stream always sends frames; fast-path never does.
  `screenshotPolicy: 'always' | 'never'` restores either extreme.

The decision and its reason are recorded per step (`screenshotKind`,
`screenshotBytes`, `promptChars` in the reasoning trace), so the two
policies can be compared from telemetry on real tasks. On the fixture
benchmark below, adaptive cuts estimated screenshot bytes by ~86% and
image tokens from ~19,200 to ~2,700 across six tasks, with the sparse
video page unchanged (full screenshot kept, correctly). The cost: in
adaptive mode capture waits for the inspect result before deciding, so a
step that does take a screenshot pays inspect-then-capture instead of
overlapping them; a step that skips it saves the capture, the upload and
the vision tokens. Whether answer quality holds on rich pages is the
thing to watch on-device — escalation after any failure is automatic.

### Prompt diet + snapshot diffing

`ai/promptDiet.ts`, applied in `buildUserContext` when `promptDiet` is on:

- Memories capped 12→6, ranked app-scoped-to-front-app first, then
  relevant to goal/window, then general preferences. Skills capped at 3,
  MCP tools 28→12 relevant-first (a small general set is still shown when
  nothing matches, so tools never become invisible). The prompt states how
  many were left out. Short lists pass through untouched.
- Previous steps compress with age: last three detailed, older summaries
  one line, factual bracketed records (fetched content, blocks, failures,
  control changes, deterministic records) keep more room.
- Node diffs: node ids are now stable across snapshots (content-derived
  in `os/snapshot.ts`; helpers numbered by position, so one inserted
  control used to renumber everything). Same window + mostly unchanged
  nodes → only added/changed nodes are sent, with removed ids and an
  unchanged count. The model can ask for the full list in its summary and
  gets it next step. Different window/page or a mostly-changed list sends
  the full list as before.

Measured on a synthetic full context (30 nodes, 14 history lines, 12
memories, 28 tools): prompt shrinks by more than 25% in tests, and the
fixture benchmark shows prompt chars 34,973→22,655 (−35%) across six
tasks. Risk to watch: a memory/tool the ranking judged irrelevant but the
task needed. The caps only bite on long lists, app-scoped memories always
survive, and the omission count is visible in the prompt.

### Parallel native helpers

`os/workerPool.ts`: one input worker plus two read workers per platform
driver. Read ops (inspect, fingerprint, windows, apps, permissions,
identify, capture, awake, screen_size, password_focused, find_window,
find_app) go to the least-busy read worker, so inspect, fingerprint,
shield window-list and capture genuinely overlap instead of queueing in
one helper. Everything else — and any unknown op — goes through a single
serial input lane, in send order, never interleaved. Helpers are
stateless per request, which is what makes this safe; a read may observe
the desktop mid-input, as it already could, and settled views still come
from the settle wait. Cost: two extra idle helper processes per platform
(started in parallel at warm-up). On Windows that means three PowerShell
helpers; first-start C# compilation happens per process, in parallel.
On-device verification still needed for helper behaviour under parallel
load (especially macOS ScreenCaptureKit capture next to AX inspect).

### Benchmark harness

`engine/benchmark.ts` + `npm run bench:browsing`
(`scripts/bench-browsing.mjs`). Six fixture tasks (literal open, literal
search, search-result open, dense orders app, sparse video page, checkout
form) accounted under baseline (1600 px every step, full nodes,
uncompressed history, model call per step) vs current policy. Screenshot
bytes/image tokens are labelled estimates; model calls, steps and prompt
chars are exact for the fixtures; human seconds are stated assumptions,
printed as such. Current fixture result:

| Task | Human (assumed) | Model calls base→now | Screenshot base→now | Image tokens est. base→now | Prompt chars base→now |
|---|---|---|---|---|---|
| open a literal address | 4s | 1→0 | 194 KB→0 KB | 1920→0 | 2255→0 |
| search a site by name | 9s | 1→0 | 194 KB→0 KB | 1920→0 | 2255→0 |
| find and open a search result | 14s | 2→2 | 388 KB→71 KB | 3840→786 | 9241→9241 |
| work a dense orders app | 22s | 3→3 | 582 KB→0 KB | 5760→0 | 13612→7530 |
| a sparse video page | 6s | 1→1 | 194 KB→194 KB | 1920→1920 | 1398→1398 |
| fill a checkout form | 45s | 2→2 | 388 KB→0 KB | 3840→0 | 6212→4486 |
| **Total** | **100s** | **10→8** | **1941 KB→265 KB** | **19200→2706** | **34973→22655** |

Tests assert the current policy beats the baseline on calls, bytes and
prompt size, so regressions fail loudly. This measures what is *sent*,
not wall-clock task time: "faster than a human" end-to-end still needs
on-device runs with a real model, using the per-step timing telemetry
(observe/model/settle, screenshot kind/bytes, prompt chars).

## CDP/DOM channel vs browser extension: pros and cons

No implementation yet; this is the decision document. Options:

1. **CDP to the user's existing browser** (Chrome DevTools Protocol over a
   debugging port the browser was launched with, or attached via
   `--remote-debugging-port` / user-data-dir tricks).
2. **CDP to a Chute-managed browser profile** (Chute launches its own
   Chromium/Chrome profile with a debugging port, separate from the
   user's daily browser).
3. **Browser extension** (content script + background worker reporting
   DOM/a11y/load events, taking element-handle actions, talking to Chute
   over native messaging or a local socket).
4. **Stay with OS a11y + vision** (current), possibly hybrid: DOM channel
   when available, OS path as fallback for everything else.

### What a DOM channel buys, whichever form it takes

- Full page structure instead of a 90-node cap: below-fold and dense-app
  controls are present, with exact element handles — click/fill by
  reference, no coordinate guessing, no scroll-and-retry to reveal nodes.
- Real load/navigation events instead of fingerprint polling: settle
  becomes "DOM quiet + network idle-ish", faster and less flaky.
- Structured reads (text, links, form values, tables) without screenshots:
  fewer vision tokens, better extraction than `fetch_url` regexes, works
  on pages that need the session.
- Deterministic sequences get much stronger: preconditions and actions
  can address stable selectors/roles, and learned sequences replay
  reliably.

### Option 1: CDP to the user's existing browser

Pros:
- The real session: logged-in sites, cookies, extensions, history,
  bookmarks — tasks just work where the user already is.
- No install beyond a launch flag; nothing to publish or review.
- Deepest control: DOM, network, console, emulation, screenshots of the
  page only (no other windows in frame).

Cons:
- Browsers do not expose CDP by default. Chrome requires launching with
  `--remote-debugging-port` (and recent versions restrict it for the
  default profile), so Chute would have to relaunch or ask the user to
  relaunch their browser — friction, and it breaks the "already open,
  logged in" promise for the running instance.
- A debugging port is full control of the browser for anything local that
  can reach it. Opening one on the user's main profile widens the attack
  surface of their most sensitive session; malware already targets exactly
  this. Hard to defend in a security story.
- Chromium-family only in practice (Chrome/Edge/Brave/Arc). Firefox has a
  partial CDP-ish protocol (WebDriver BiDi is the future there); Safari
  has none. Browser coverage is a real regression vs OS a11y, which works
  everywhere.
- Visibility/control: actions happen inside the page; the overlay cursor
  and "I'm working" banner still work, but element-handle actions have no
  visible mouse movement, which can feel ghostly unless Chute animates
  highlights. Manageable, but it is design work.
- Fragile against browser updates: debugging-port policy has tightened
  before and may again.

### Option 2: CDP to a Chute-managed profile

Pros:
- Clean security story: the debugging port only controls a profile Chute
  owns, launched by Chute, closable by Chute. The user's main browser is
  untouched.
- Predictable: known browser, known flags, known profile state; easy to
  reset; great for benchmarks and deterministic replay.
- No store review, no extension permissions UX.

Cons:
- No session: the user must log in again inside Chute's browser, per
  site. That is the single biggest UX cost — most real browsing tasks are
  "in my account". A separate profile also means separate history,
  passwords, extensions, and a second browser window to keep track of.
- Credential handling moves into Chute's profile: vault/sign-in flows
  must target it, and users will (reasonably) ask where those cookies
  live and who can read them.
- Still Chromium-only; still a second-class citizen next to the user's
  real browser. Feels like a sandboxed toy for exactly the tasks that
  matter most.
- Shipping/launching a browser: detect installed Chrome vs bundling
  Chromium (size, updates, licensing, platform differences).

### Option 3: Browser extension

Pros:
- Runs in the user's real browser with the real session, on Chrome,
  Edge, Brave, Firefox (WebExtensions; Safari needs its own packaging).
- Permission model users already understand: install, grant site access
  (or activeTab), revoke any time. No debugging port, no relaunch.
- Content script sees the DOM as the page sees it; background worker can
  report navigation/load events, tab state, and take element actions.
  Native messaging gives a clean, authenticated local channel to Chute.
- Visible presence: extension badge/popup can show "Chute is working on
  this tab", complementing the overlay; per-tab opt-in is natural.
- Failure isolation: if the extension is absent/disabled, Chute falls
  back to the OS path and says so.

Cons:
- Distribution: Chrome Web Store / Firefox AMO review, signing, update
  pipeline, and store policy risk (automation extensions get scrutiny;
  broad host permissions are the sensitive part — activeTab + optional
  permissions mitigate but complicate UX).
- Install friction: a separate install step, per browser, with its own
  onboarding; users on unsupported browsers get the fallback.
- Extension APIs are a subset of CDP: no raw network interception, some
  pages are off-limits (web store, internal pages, other extensions),
  cross-origin iframes need per-frame scripts, and synthetic events from
  content scripts are `isTrusted: false`, which some sites reject for
  clicks/typing. Filling forms via value+events usually works; some
  frameworks need care.
- Maintenance surface: manifest V3 service-worker lifecycle, per-browser
  quirks, versioning the Chute↔extension protocol, keeping rules/shield
  semantics identical across channels (a hidden site must stay hidden in
  DOM reads too — the shield has to apply before anything reaches the
  model).
- Security review burden is real but bounded: the extension is a powerful
  component and must be treated like one (least privilege, no remote
  code, signed updates, local-only channel).

### Option 4: stay OS a11y + vision (hybrid fallback regardless)

Pros: works in every browser and every app, one code path, no install,
no new permission surface, control visibility already solved.
Cons: the 90-node ceiling, coordinate clicking, fingerprint settle, and
screenshot tokens remain; dense web apps stay the weak spot.

### Recommendation

**Extension first, as an optional accelerator; OS path stays the
fallback and the only path outside browsers.** It is the only option that
keeps the user's real session without opening a debugging port on it, it
covers Firefox as well as Chromium, and its permission story matches how
Chute already asks. Start narrow: read-only DOM/a11y snapshot + load
events for the active tab (activeTab), element-handle click/fill behind
the existing rules/approvals/shield, native-messaging channel, badge
showing when Chute is working on the tab. Measure against the benchmark
harness before widening permissions.

CDP to a managed profile is worth keeping as a later option for
benchmarks, kiosk-style tasks and users who prefer isolation — not as the
main path, because the missing session kills most real tasks. CDP to the
user's existing browser is not recommended: relaunch friction plus a
debugging port on the main profile is the worst combination of UX and
security, however good the protocol is.

Whichever channel: rules, approvals, shield blackout, control handover
and the deterministic allowlist must apply identically, and the model
must be told which channel a snapshot came from. That parity work is
part of the cost of any of these options, not an afterthought.
