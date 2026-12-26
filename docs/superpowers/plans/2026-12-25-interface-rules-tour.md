# Interface, App Rules and Tour Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Part 1 of the approved design: sentences and the parachute descent replace the settings sidebar, app rules are enforced by the engine, and a short skippable tour replaces the setup card.

**Architecture:** Rules are pure functions in `src/shared/rules.ts`, stored and learned by `RuleBook` in `src/main/rules/`. A shield wraps the OS driver, so every consumer (tasks, skills, MCP, the "What Chute sees" view) gets snapshots with hidden apps already removed; screenshots are blacked out in the one function that takes them. In the renderer, one `Descent` component shows every deep subject, and `Sentence`/`Phrase` show settings.

**Tech Stack:** Existing: Electron 45, React 19, Zustand, Tailwind 4, Vitest 5. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-25-chute-next-design.md`, Part 1

## Global Constraints

- The engine checks rules, not the model. One check for tasks, (later) automations and MCP.
- Never look = no control names, no page address, its window blacked out in every screenshot. Position unknown: no screenshot.
- Always asked, never learned: paying, permanent deletion, sending to a new recipient. (Sign-in, accounts and passwords follow in parts 3 and 5.)
- Suggest a rule after 3 equal approvals in a row; a "no" doubles the number for that case; a refusal or edit resets it.
- Stored per approval: kind, app or site, recipient. Never the text.
- At most one extra question per task.
- Tour: at most three steps, in the bar, Skip always visible, skipping is final, "Show me around" replays.
- Copy: short, plain, sentence case. Colours, radii and type sizes only as already used in `styles.css`.
- Reduced motion: heights switch without movement.
- Run tests with Ollama blocked: `NODE_OPTIONS="--require <scratchpad>/noollama.cjs" pnpm vitest run`.

## Review Focus

1. A click by coordinates that lands on a hidden window *behind or beside* the front one: must be blocked (Task 4).
2. A hidden app partly covered by a normal window: only its visible part is black, the front app stays readable; a transparent overlay window does not count as covering (Task 3).
3. A browser whose address cannot be read: "yes" rules do not apply; a hidden site named in the window title is still hidden (Task 1, 3).
4. A task typed while the panel is open ("open skills folder in Explorer"): Enter starts the task and does not open a setting (Task 6).
5. A rule for "Mail" must not make "Proton Mail" more permissive, but may make it stricter (Task 1).

---

### Task 1: Rules and how they are decided

**Files:** Create `src/shared/rules.ts`; Test `tests/rules.test.ts`

**Produces:**
```ts
type Ability = 'look' | 'act' | 'send' | 'change' | 'pay' | 'signin';
type RuleAnswer = 'yes' | 'ask' | 'never';
interface AppRule { id: string; target: string; ability: Ability; answer: RuleAnswer; recipient?: string; source: 'user' | 'learned' | 'builtin'; createdAt: number }
interface Place { app: string; title?: string; url?: string }
isSite(target): boolean
hostOf(url?): string | undefined
isBrowser(app): boolean
matches(rule, place, recipient?): boolean
decide(rules: AppRule[], ability, place, recipient?): AppRule | undefined   // the winning rule
HIDDEN_BY_DEFAULT: AppRule[]                                                 // look/never, source builtin
withDefaults(own: AppRule[]): AppRule[]   // own + defaults that own does not override (same target + ability)
ruleSentence(rule): string
```
- Specificity: recipient > longer site > shorter site > app. Tie: never > ask > yes.
- `yes` needs the exact app name (after dropping `.exe`, case, punctuation and a short alias table: Chrome, Edge, Word, Excel, PowerPoint, Outlook, VS Code). `ask` and `never` also match when the rule's words occur in the app name.
- Site matches host or subdomain. No readable address in a browser: `yes` never matches; `never`/`ask` match when the site's first label (4+ letters) is a word in the title.

- [ ] Tests: each bullet above, Review Focus 3 and 5, subdomain spoof `ing.nl.evil.com`, own rule replacing a default, sentences "In Mail it asks before sending." / "In Bank it never looks." / "In Mail it sends to noor@x.nl without asking."
- [ ] Run, see it fail; implement; run, see it pass; commit.

### Task 2: Storing and learning

**Files:** Create `src/main/rules/ruleBook.ts`; Test `tests/rule-book.test.ts`

**Consumes:** Task 1, `assessRisk`, `LocalStore.getSettingValue/setSettingValue`. **Produces:**
```ts
class RuleBook {
  constructor(store: LocalStore)
  list(): AppRule[]                       // own rules, newest first
  save(input: Pick<AppRule,'target'|'ability'|'answer'|'recipient'>): AppRule[]
  remove(id): AppRule[]
  hides(place: Place): boolean
  knowsLook(place: Place): boolean        // some look rule applies, so no money question
  check(action: ComputerAction, screen?: A11ySnapshot): Verdict
  noted(verdict: Verdict, outcome: 'same' | 'changed' | 'refused'): void
  takeSuggestion(): RuleSuggestion | undefined
  answerSuggestion(id, yes: boolean): AppRule[]
}
interface Verdict { answer: RuleAnswer; ability?: Ability; place: Place; reason?: string; risk?: Risk; recipient?: string; learnable: boolean }
interface RuleSuggestion { id: string; text: string }
```
- `check` order: hidden place → never; `act` rule for input; then the risk (send, publish → send; pay; delete → change; sign-in buttons → signin). Without a rule: ask when `confirmRisky`, else yes. Sign-in without a rule: yes.
- With `confirmRisky` on, "yes" becomes "ask" for pay, permanent deletion, and a recipient that is unknown or was never approved.
- Permanent = every deletion except to the bin (label "move to trash/bin", or a file manager's delete key without Shift).
- Recipient = the value of a To/Aan/An/À/Para field, or in a chat app the window title without counters. 80 characters or longer: unknown.
- [ ] Tests: 3 approvals → one suggestion with the exact text "You approved the last 3 messages to noor@x.nl in Mail. Stop asking there?"; no → 6; edit resets; pay never learned; new recipient asked in spite of a rule; stored JSON does not contain the draft.
- [ ] Red, green, commit.

### Task 3: Not looking

**Files:** Create `src/main/rules/shield.ts`; Modify `src/main/os/driver.ts`, `windows.ts`, `macos.ts`, `linux.ts`, `native/*` (new op `windows`), `src/main/index.ts` (`captureScreen`); Test `tests/shield.test.ts`, `tests/functional/driver-parity.test.ts`

**Produces:**
```ts
interface ScreenWindow { app: string; title: string; bounds?: BoundingBox; solid: boolean }  // front first
OSDriver.listWindows?(): Promise<ScreenWindow[]>
shieldDriver(driver: OSDriver, rules: RuleBook): OSDriver
class Shield { hiddenAreas(windows: ScreenWindow[]): BoundingBox[] | null }                   // null: take no screenshot
toImageAreas(areas, geometry): BoundingBox[]
blackOut(bitmap: Buffer, width: number, height: number, areas: BoundingBox[]): void           // BGRA, in place
A11ySnapshot.hidden?: boolean
```
- A hidden front app keeps its `processName`; title, nodes and address are removed. Titles of hidden background windows too. The titles of browser windows seen on a hidden site are remembered, so they stay black when they move to the back.
- The Windows helper lists untitled windows as well (menus, pop-ups); `solid` is false for layered, click-through and tool windows. macOS lists all layers. Linux X11 has no bounds → null when a hidden app is open; Wayland uses the accessibility list the same way.
- `captureScreen` lists windows before and after the shot and blacks out both.
- [ ] Tests: Review Focus 2, unknown bounds → null, redaction, remembered title, geometry with scale and offset, driver parity for `windows`.
- [ ] Red, green, run the real Windows helper once, commit.

### Task 4: One check in tasks and MCP

**Files:** Modify `src/main/engine/orchestrator.ts`, `src/main/mcp/mcpServer.ts`, `src/main/skills/manager.ts`, `src/main/index.ts`, `src/shared/{types,ipc}.ts`, `src/preload/index.ts`, `src/renderer/components/QuestionCard.tsx`; Test `tests/functional/app-rules.test.ts`

**Produces:** `SessionOrchestrator(..., rules?: RuleBook)`; `orchestrator.askUser(question): Promise<string>` (outside a run, 2 minutes, then refused); `SessionStreamEvent.suggestion`, `SendCommandResponse.suggestion`; IPC `chute:rules:list|save|remove|suggestion`; bridge `listRules, saveRule, removeRule, answerRuleSuggestion`; `approval.risk` gains `'signin' | 'act'`.
- Blocked: recorded like a guardrail, reason names the rule. `act: ask` asks once per task and app. A pointer action belongs to the frontmost window under the point.
- Money overview (a balance word, or an IBAN with 3+ amounts) in a place without a look rule: ask before anything goes to the model: "Don’t look here" (rule), "Look this time", "Always fine here" (rule). At most once per task.
- [ ] Tests: hidden app: no name, address or picture in any model call; Review Focus 1; rule yes to a known recipient sends without asking; money question before the first model call; MCP `chute_execute_action` asks before Send and `chute_inspect_ui` shows nothing of a hidden app.
- [ ] Red, green, commit.

### Task 5: Undo one change

**Files:** Modify `src/main/engine/undo.ts`, orchestrator, ipc, preload, store; Test `tests/functional/changes.test.ts`

**Produces:** `RunChange { id: string; text: string; undoable: boolean; why?: string }`; `UndoJournal.changes()`, `.revert(id)`, `.note(text, why)`; `SendCommandResponse.changes`; `undoLastRun(changeId?)`.
- Texts: `saved plan.md`, `remembered “Likes tea”`, `typed in Mail`, `sent a message to X in Mail`, `deleted something in X`, `paid in X`, `published in X`. Typing that was sent is replaced by the sending. Typing followed by other input stays listed, not undoable: "Something else happened after it".
- [ ] Tests: undo one of three leaves the others; a plain answer has no changes; a preview has none.
- [ ] Red, green, commit.

### Task 6: One input and the sentences

**Files:** Create `src/renderer/intent.ts`, `src/renderer/panels/{Sentence,HomePanel,RuleSentences}.tsx`; Modify `CommandRow.tsx`, `HudApp.tsx`, `Panel.tsx`, store, `styles.css`; Remove `BehaviourPanel.tsx`; Test `tests/intent.test.ts`, `tests/functional/interface.test.tsx`

**Produces:**
```ts
type Intent = { kind: 'setting'; label: string; patch: Partial<AppSettings> } | { kind: 'rule'; label: string; rule: … } | { kind: 'open'; label: string; panel: PanelId; path?: string[] } | { kind: 'task'; label: string };
readIntent(text: string): Intent     // whole sentence must match; anything else is a task
PanelId = 'none' | 'home' | 'did' | 'skills' | 'known' | 'tools' | 'thinking' | 'computer'
```
- The line under the input: "Enter: turn captions off", "Enter: open Skills", "Enter: start this task". Shift+Enter always starts a task.
- `Phrase` is a button inside the sentence; its choices unfold under the sentence, arrow keys choose, Escape closes only the choices.
- [ ] Tests: settings, rules and openings in English and Dutch; Review Focus 4; every setting of the old Behaviour and Appearance panels is reachable as a phrase.
- [ ] Red, green, commit.

### Task 7: The descent

**Files:** Create `src/renderer/panels/{Descent,subjects}.tsx`; Modify `Panel.tsx`, `styles.css`, store; Test `tests/descent.test.tsx`

**Produces:** `Stop { id; title; note?; problem?; items?: Stop[]; body?: ReactNode }`; `<Descent subject label stops filter onLeave/>`; store `heights: Record<string, string[]>`, `setHeight(subject, path)`.
- Heights overview, list, detail = path length 0, 1, 2; a stop with a body and no items is detail. The rail is `role="slider"`, `aria-valuetext` Overview/List/Detail, dragging or arrow keys on it change height.
- Skills: kinds → skills → summary and headings → everything. Known: subjects (general, or per app) → facts → where it came from. Did: tasks → steps → evidence. Tools, Thinking and voice, This computer: existing components as details.
- [ ] Tests: keys Up/Down/Enter/Right/Left/Escape at each height; typing filters and jumps on one match; typing on keeps it there; long text is complete one step down; remembered height; failed task opens at the failed step.
- [ ] Red, green, commit.

### Task 8: After a task

**Files:** Modify `RunCard.tsx`, store; Test `tests/functional/interface.test.tsx`
- Answer without changes: as now, no report. 1–5 changes: "Chute saved plan.md and typed in Mail." with undoable phrases as buttons. More than five: "Made 7 changes in Mail." with "Show the steps" → What Chute did, at that task.
- The suggestion from Task 4 under the result: "Stop asking" / "Keep asking".
- [ ] Red, green, commit.

### Task 9: Tour and asking later

**Files:** Create `src/renderer/hud/{Tour,AskLater}.tsx`; Modify `store.ts` (settings `tour: 'new' | 'news' | 'done'`, `askedLater: string[]`), HudApp, `computer` subject; Test `tests/tour.test.tsx`
- Steps and copy as in the spec. Examples: "What is on my screen?", "What can you do?", "Remember that I like short answers". Existing users (`setupDone`) get `news`: one line, gone after closing.
- First preview that would click: "May Chute click and type?" with "Yes, do it" / "Not now". Model: tested automatically on first launch; asked only if none works. Mac access: only once a task was started.
- [ ] Tests: skip is final, own request counts as step 1, old settings → news, one question at a time, Not now is remembered, nothing appears while typing.
- [ ] Red, green, commit.

### Task 10: Whole check

- [ ] `pnpm typecheck`, full suite, `pnpm build`.
- [ ] The real app in a separate profile: open the panel, descend by keyboard, change a phrase, take the tour, hide an app and look at the actual screenshot Chute takes.
- [ ] Review the whole branch against the spec and the Review Focus; fix what matters.
