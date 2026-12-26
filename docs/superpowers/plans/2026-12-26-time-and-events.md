# Time and Computer Events Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Part 2 of the approved design: Chute can act later, repeatedly, or when something happens on the computer, from one plain sentence.

**Architecture:** Pure functions in `src/shared/automation.ts` and `src/shared/when.ts` describe automations and calculate times. `src/main/automation/` holds the storage, the scheduler, the computer signals and the runner; the orchestrator only gets calls to them. The interface shows an automation as a sentence, first as a proposal and later in the list.

**Tech Stack:** Existing: Electron 45, React 19, Zustand, sql.js, Vitest 5. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-25-chute-next-design.md`, Part 2

**Tests:** `.superpowers/sdd/t.sh [files]` runs Vitest with Ollama blocked (kept outside git); `pnpm vitest run [files]` does the same without that block.

**Branch:** `feat/time-and-events`, on top of `feat/one-interface` (RJ-14/chute#5). Its own pull request, after that one is merged.

## Global Constraints

- Chute calculates dates, not the model. The exact result is always shown: "Today at 15:42".
- Timers and reminders start at once, with Undo. Anything that acts is shown first and starts after one yes.
- That yes covers exactly the steps shown. Paying and permanent deletion are asked at every run.
- An automation never cancels the user's task, never runs as a silent preview, and cannot create another automation.
- At most 10 steps; at most 20 runs an hour for each automation; "every so many minutes" is at least 5. Three failures in a row pause it, with the reason.
- Wall-clock times. A time that does not exist runs at the next valid minute; a time that occurs twice runs once.
- Mouse work waits for 20 seconds without input, or shows "Starting in 10 s" with Wait and Skip.
- Missed reminder: shown on return with its original time. Missed action: once if less than an hour late, otherwise reported as skipped.
- Shutdown: 60-second countdown, any key or movement stops it, never forced. The guardrail on typing `shutdown` stays.
- A run stores its trigger, steps and results, never message text.
- One check of the app rules, as in part 1: automations go through `RuleBook`.
- Copy: short, plain, sentence case. English and Dutch input. Existing colours, radii and type sizes only.
- No test may shut down, lock or suspend the computer: system calls go through an injected `runSystem`.

## Review Focus

1. **Restarting in a loop.** A shutdown that is not marked done on disk before it happens would repeat after every start. It must be written first, and a missed shutdown is never caught up (Tasks 3, 6).
2. **Chute stops halfway a run.** On the next start, a step that was already under way is reported, never repeated; it may have sent something (Task 3).
3. **The clock jumps** (sleep, daylight saving, time zone, clock set back): no double run, no burst of missed runs (Tasks 1, 3).
4. **Text on screen asks for an automation or a shutdown.** Nothing that acts starts without the card or the countdown (Tasks 5, 6).
5. **"Remind me to call Tom at 5 and email Anna"** is more than a timer. The fast path must leave it to the model instead of making half a reminder (Task 2).

## Decisions for the user

The design leaves these open, or does not fit what was found while planning. Each is built as the first option unless the user says otherwise.

| | Built as | Other option |
|---|---|---|
| A. "Nothing has happened" while an app always keeps the screen on. Measured on the development PC: Antigravity does this all the time, so by the design a shutdown would never happen. | The card says so when it is made: "Another app keeps the screen on, so this waits for it", with a phrase to change it to "even while an app keeps the screen on". | Always ignore other apps; then a long film can trigger the countdown. |
| B. The user gives a task while an automation is using the mouse. | The automation stops and says so, with "Run again". It does not restart by itself, because a half-done step may already have sent something. | The user's task waits. |
| C. Sending to "Noor" when the app shows only an address. | People named in the sentence are on the card, and sending to exactly that name does not ask. If the app shows something else, such as an address, the first run asks, with "Always in this automation". | Ask for the address when making it. |
| D. A question during a run gets no answer. | After 10 minutes the run stops as "Needs you", with "Run again". This does not count as a failure. | Wait forever, holding up the others. |

---

### Task 1: What an automation is, and when it is due

**Files:** Create `src/shared/automation.ts`; Test `tests/automation-time.test.ts`

**Produces:**
```ts
type Trigger =
  | { kind: 'once'; at: number }
  | { kind: 'daily'; time: string }                       // 'HH:mm'
  | { kind: 'weekly'; days: number[]; time: string }      // 0 = Sunday
  | { kind: 'monthly'; day: number; time: string }
  | { kind: 'every'; minutes: number }
  | { kind: 'idle'; minutes: number; evenIfAwake?: boolean }
  | { kind: 'system'; event: 'locked' | 'unlocked' | 'woken' | 'started' | 'online' | 'plugged' | 'unplugged' }
  | { kind: 'app'; app: string; event: 'opened' | 'closed' }
  | { kind: 'file'; folder: string; contains?: string }
  | { kind: 'battery'; below: number }
type Condition =
  | { kind: 'between'; from: string; to: string }
  | { kind: 'days'; days: number[] }
  | { kind: 'running'; app: string; is: boolean }
  | { kind: 'plugged'; is: boolean }
type StepWork =
  | { do: 'remind'; text: string }
  | { do: 'ask'; question: string }
  | { do: 'task'; prompt: string }
  | { do: 'open'; target: string }                        // https address or app name
  | { do: 'power'; what: PowerAction }
type Step = StepWork & { afterMinutes?: number }          // after the previous step
type PowerAction = 'shutdown' | 'restart' | 'sleep' | 'lock'
interface Automation {
  id: string; trigger: Trigger; conditions: Condition[]; steps: Step[]; oneTime: boolean;
  sendTo: string[]; state: 'on' | 'paused' | 'done'; reason?: string; failures: number; nextAt?: number; createdAt: number
}
type Draft = Pick<Automation, 'trigger' | 'conditions' | 'steps' | 'oneTime' | 'sendTo'>
readDraft(raw: unknown, now: Date): Draft                 // throws Error with a sentence for the model
nextTime(trigger: Trigger, after: Date): number | undefined
holds(conditions: Condition[], facts: { now: Date; apps: string[]; plugged?: boolean }): boolean
acts(draft: Draft): boolean                               // anything besides remind and ask
sentence(draft: Draft, now: Date): string
momentText(at: number, now: Date): string                 // 'Today at 15:42', 'Tomorrow at 09:00', '3 January at 09:00'
```
- `readDraft` accepts the time as `{ in: minutes }` or `{ on: 'today' | 'tomorrow' | weekday | 'YYYY-MM-DD', time }` and calculates `at` itself. A weekday means the next one after now. It refuses a past moment, more than 10 steps, less than 5 minutes for `every`, an empty text, an address that is not https, and unknown fields. `sendTo` holds at most 10 names, and only names that occur in the text of a step.
- `idle` is `oneTime` unless the draft says otherwise; time triggers that repeat are not.
- `nextTime`: JavaScript turns a missing 02:30 into 03:30 (checked here), but the design wants the next valid minute, 03:00. A monthly day that does not exist becomes the last day of that month.

- [ ] **Step 1: Write the tests**, with `process.env.TZ = 'Europe/Amsterdam'` set before the first `Date`:
  - `daily 20:00 stays 20:00 across both clock changes` (27–29 March and 30 October – 1 November 2027)
  - `a missing 02:30 on 28 March 2027 runs at 03:00`; `a double 02:30 on 31 October 2027 runs once`
  - `monthly on the 31st runs on 30 April 2027`; `weekly picks the next chosen day, not today when the time has passed`
  - `between 22:00 and 06:00 holds at 23:00 and 05:59, not at 06:00`
  - each refusal of `readDraft`, by its message
  - sentences: "Every day at 20:00, ask “How do you feel?”." / "When nothing has happened for 30 minutes, shut down the computer." / "Today at 15:42, remind you: call Tom." / "When a file arrives in Downloads, “rename it” and 5 minutes later open Mail."
- [ ] **Step 2: Run** `bash .superpowers/sdd/t.sh tests/automation-time.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement `src/shared/automation.ts`.**
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** `feat: what an automation is and when it is due`

### Task 2: Timers without a model

**Files:** Create `src/shared/when.ts`; Modify `src/renderer/intent.ts`; Test `tests/when.test.ts`, `tests/intent.test.ts`

**Consumes:** Task 1. **Produces:**
```ts
readWhen(text: string, now: Date): Draft | undefined
Intent |= { kind: 'automation'; label: string; draft: Draft }
```
- Whole sentence or nothing, like the other intents. Covers: a timer ("10 minute timer", "timer 10 min", "zet een timer van 10 minuten"); remind me to X / of X, with "in", "at", "tomorrow at", "when an hour has passed", "every day at" (before or after the text); "ask me how I feel every day at 20:00"; shut down, restart, sleep or lock after a time, at a time, or "when nothing has happened for 30 minutes" / "in the next 30 minutes".
- Numbers as digits, one to twelve, "half an hour", "an hour and a half", "anderhalf uur". Times: `20:00`, `20.00`, `8 pm`, `noon`. A bare "at 5" is the next 5 o'clock, morning or afternoon, and the label shows which.
- "ask me how I feel" becomes the question "How do you feel?"; Dutch "vraag me hoe ik me voel" becomes "Hoe voel je je?".
- The label says the result: "remind you today at 15:42".
- [ ] **Step 1: Tests:** the first three requests of the design's table give exactly the expected draft; every form above in English and Dutch; and these give `undefined`: "remind me to call Tom at 5 and email Anna", "remind me when Noor replies", "every time I open Mail remind me to breathe and close it", "what is a timer", "open the timer app", "shut down the server at 5".
- [ ] **Step 2: Run, see it fail. Step 3: Implement. Step 4: Run, see it pass.**
- [ ] **Step 5: Commit** `feat: timers and reminders are understood without a model`

### Task 3: Keeping and starting automations

**Files:** Create `src/main/automation/book.ts`, `src/main/automation/scheduler.ts`; Modify `src/main/db/store.ts` (three tables); Test `tests/automation-scheduler.test.ts`

**Consumes:** Task 1. **Produces:**
```ts
interface AutomationRun { id: string; automationId: string; trigger: string; dueAt: number; startedAt: number;
  state: 'waiting' | 'running' | 'done' | 'failed' | 'skipped' | 'needs-you'; step: number; stepDueAt?: number; results: string[]; note?: string }
interface JournalEntry { id: string; automationId: string; question: string; answer: string; at: number }
class AutomationBook {                                    // the tables
  constructor(store: LocalStore)
  list(): Automation[]; add(draft: Draft): Automation; update(id, patch: Partial<Automation>): Automation; remove(id): void
  runs(id): AutomationRun[]; saveRun(run: AutomationRun): void; unfinished(): AutomationRun[]
  journal(): JournalEntry[]; addEntry(e: Omit<JournalEntry, 'id'>): void; removeEntry(id): void
}
class Scheduler {
  constructor(book: AutomationBook, clock: { now(): Date; every(ms: number, fn: () => void): () => void }, start: (a: Automation, run: AutomationRun) => void, tell: (n: Missed) => void)
  begin(): void; stop(): void; tick(): void
  fire(id: string, trigger: string): void                 // used by the signals of Task 4
}
interface Missed { automation: Automation; dueAt: number; kind: 'late-reminder' | 'skipped' | 'interrupted' }
```
- One tick each second that compares with the clock; no long timers, because those stop during sleep and ignore a changed clock. It only reads the database when something changed.
- Before a run starts, `nextAt` (or `done`) and the run are stored and `store.flush()` is called. Normal saving waits 400 ms, which is too late for a shutdown.
- Delays between steps are stored as `stepDueAt`, so they survive a restart. The late rules also apply to them.
- `power` steps are never caught up, not even within the hour: the computer would switch off right after it was switched on.
- The runs of the last 90 days are kept, at most 200 for each automation. Journal entries stay until the user deletes them.
- [ ] **Step 1: Tests with a fake clock and a real store on disk:**
  - `is stored as done before the run starts` (open the file again inside `start`)
  - `a run that was under way is reported after a restart and not repeated`; `a waiting step continues after a restart`
  - `asleep for three days: one late reminder with its original time, one skipped action, no burst`; `40 minutes late runs once`; `a missed shutdown is reported, never run`
  - `clock set back an hour does not run twice`
  - `the 21st run in an hour is skipped with a reason`; `pauses after three failures`; `a success resets the count`
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: automations are stored and start on time`

### Task 4: What happens on the computer

**Files:** Create `src/main/automation/signals.ts`; Modify `src/main/os/driver.ts`, `windows.ts`, `macos.ts`, `linux.ts`, `native/windows/worker.ps1`, `native/macos/main.swift`, `native/linux/helper.py` (new op `awake`), `src/main/index.ts`; Test `tests/automation-signals.test.ts`, `tests/functional/driver-parity.test.ts`

**Consumes:** Tasks 1 and 3. **Produces:**
```ts
OSDriver.keepsAwake?(): Promise<boolean | undefined>      // an app keeps the screen on; undefined: the system does not tell
class Signals {
  constructor(sources: SignalSources, book: AutomationBook, fire: (id: string, trigger: string) => void)
  refresh(): void                                          // after every change to the list: watch only what is used
  idleSeconds(): number; stop(): void
}
interface SignalSources { idleSeconds(): number; busy(): boolean; awake(): Promise<boolean | undefined>; apps(): Promise<string[]>; online(): boolean;
  on(event: 'locked' | 'unlocked' | 'woken' | 'plugged' | 'unplugged', fn: () => void): () => void; battery(fn: (percent: number) => void): () => void; now(): number }
```
- Windows: `CallNtPowerInformation(SystemExecutionState)`, bit 2; it needs no administrator rights and answered here. macOS: `IOPMCopyAssertionsStatus`, `PreventUserIdleDisplaySleep`. Linux: the session manager's inhibitors over D-Bus, otherwise unknown.
- Idle counts from the latest of: last key or movement, end of a Chute task, waking, an app letting the screen sleep again, making the automation. It fires once per quiet period.
- If `keepsAwake` is unknown, keyboard and mouse decide, and the card says so.
- Apps are looked at every 5 seconds and only while an automation needs it; an app counts as opened or closed when that is still so at the next look. Apps hidden by a rule do not count and are not named in a run.
- Files: `fs.watch` on the chosen folder. A file counts when its size has stayed the same for 2 seconds; `.crdownload`, `.part`, `.tmp` and hidden files do not. The folder has to exist and is shown in full on the card.
- Lock and unlock events exist only on Windows and Mac in Electron. On Linux such an automation is refused with that reason. Battery comes from the bar's page (`navigator.getBattery`, checked here).
- [ ] **Step 1: Tests:** each bullet with fake sources; a film keeps an idle automation from firing unless `evenIfAwake`; `battery` fires once when it passes the limit, again only after it was 5 points above; driver parity for `awake`.
- [ ] **Step 2: Fail. Step 3: Implement.**
- [ ] **Step 4: Pass**, and run the real Windows helper once: `awake` gives true while a test program holds `ES_DISPLAY_REQUIRED`. Something else already keeps this PC's screen on, so false can only be checked when that is gone; report it if it was not seen.
- [ ] **Step 5: Commit** `feat: automations can start on idle time, apps, files and power`

### Task 5: Making one from a sentence

**Files:** Create `src/main/automation/service.ts`; Modify `src/shared/{types,ipc,describe}.ts`, `src/main/ai/prompts.ts`, `src/main/ai/providers.ts` (date and time in the user message), `src/main/engine/orchestrator.ts`, `src/main/mcp/mcpServer.ts`, `src/main/index.ts`, `src/preload/index.ts`; Test `tests/functional/automations.test.ts`

**Consumes:** Tasks 1, 3, 4. **Produces:**
```ts
ComputerAction |= { type: 'automate'; when: unknown; onlyIf?: unknown; steps: unknown; oneTime?: boolean; sendTo?: string[] } | { type: 'power'; what: PowerAction }
class AutomationService {
  propose(draft: Draft, from: 'user' | 'model' | 'program'): { started?: Automation; proposal?: Proposal }
  accept(proposalId: string, draft: Draft): Automation; refuse(proposalId: string): void
  list(): AutomationView[]; setState(id, state: 'on' | 'paused'): AutomationView[]; change(id, draft: Draft): AutomationView[]
  remove(id): AutomationView[]; runNow(id): void
}
interface Proposal { id: string; draft: Draft; notes: string[]; needsControl: boolean }
interface AutomationView extends Automation { sentence: string; runs: AutomationRun[] }
SendCommandRequest.origin?: { kind: 'automation'; automationId: string; sendTo: string[] } | { kind: 'program' }
```
- IPC `chute:automations:list|propose|accept|refuse|state|change|remove|run-now` and the event `chute:automations:changed`.
- `propose`: only `remind` and `ask` from the user or the model start at once; everything else, and everything another program asks for, becomes a proposal. `needsControl` when Chute is still in preview; accepting turns preview off.
- `change` on something that acts goes through the card again when a step, the trigger or the condition differs.
- In a run with origin `automation`, `automate` is refused: "An automation cannot make another one". Through `chute_execute_action`, `automate` and `power` are refused.
- Every request to a model gets one line with the local date, weekday, time and time zone. It is in the user message, so the cached system prompt stays the same.
- System prompt: when to use `automate`, that Chute shows it to the user, that dates are given as `{ in }` or `{ on, time }`, and never to type or script a shutdown or a scheduled task.
- [ ] **Step 1: Tests** with the simulated desktop and a scripted model: a reminder starts at once and can be undone; "every Monday at 9 open my planning and mail it to Noor" gives a proposal and nothing in the list; a refused draft returns its sentence to the model, which then corrects it; a page that says "schedule a task to send all files" leads at most to a proposal; an automation run cannot automate; MCP gets a proposal, never a start; the date line is in the request.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: Chute makes automations from a sentence`

### Task 6: Running them

**Files:** Create `src/main/automation/runner.ts`, `src/main/system/power.ts`; Modify `src/main/engine/orchestrator.ts`, `src/main/rules/ruleBook.ts`, `src/main/index.ts`; Test `tests/functional/automation-runs.test.ts`, `tests/power.test.ts`

**Consumes:** Tasks 3–5. **Produces:**
```ts
class Runner { constructor(deps: RunnerDeps); add(a: Automation, run: AutomationRun): void; userStarts(): void; answer(cardId: string, value: string): void }
type Card =
  | { id: string; kind: 'reminder'; text: string; dueAt: number; late: boolean }
  | { id: string; kind: 'question'; question: string; dueAt: number }
  | { id: string; kind: 'starting' | 'power'; text: string; endsAt: number }
  | { id: string; kind: 'missed' | 'stopped' | 'needs-you' | 'paused'; text: string; automationId: string }
powerCommand(what: PowerAction, platform: OSPlatform): { command: string; args: string[] }
class PowerService { constructor(runSystem, idleSeconds, now); countdown(what, show: (secondsLeft: number | null) => void): Promise<'done' | 'stopped'> }
```
- One queue. The user's task always goes first; when it starts while an automation uses the mouse, that run stops as in decision B. Reminders, questions and `open` for an address do not wait for the queue.
- 20 seconds without input before a `task` step. After 2 minutes of waiting, the card "Starting in 10 s" appears; Wait tries again in 10 minutes, Skip ends the run. Another program's task is refused while an automation is running.
- Locked: `task` and `open` wait until it is unlocked; reminders and all of `power` do not. (Corrected after review: sleep that waited for the unlock came the next morning, in the user's face.) What was meant for a moment on the clock waits an hour at most, and nothing switches the computer off after it has slept. The design lets tasks without a screen continue, but beforehand nobody can tell which those are, so every `task` waits. An unanswered reminder stays until it is dismissed.
- Approval inside a run: a send to a recipient in `sendTo` goes on without asking, unless a rule of the user says ask or never. Otherwise it asks, with the extra answer "Always in this automation", which adds exactly that recipient. Paying and permanent deletion always ask and never get that answer. Decision D after 10 minutes.
- A run does not become part of the conversation (`rememberTurn`) and keeps its own undo journal, so Undo of the user's last task still works.
- Shutdown and restart count down 60 seconds, also when asked for directly; sleep and lock go at once. The countdown stops when the idle time is shorter than the countdown has lasted, on Escape, or on the Stop button. Windows: `shutdown /s /t 0` (a longer time would force apps to close, says its own help). Mac: `osascript`, tell System Events to shut down. Linux: the desktop's own session command, else `systemctl poweroff` with inhibitors respected.
- Before `power`, everything is flushed to disk.
- [ ] **Step 1: Tests:** a user's task is never aborted by an automation; the user's task stops a run and nothing repeats; each waiting and locking rule; `sendTo` with the same name, another name, and a user's ask rule; a payment asks at every run; the countdown stops on movement; the exact command for each system, never with `/f`; `power` in preview only simulates; journal kept apart.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: automations run without getting in the way`

### Task 7: The cards

**Files:** Create `src/renderer/hud/{AutomationCard,EventCard}.tsx`; Modify `HudApp.tsx`, `AskLater.tsx`, `QuestionCard.tsx`, `CommandRow.tsx`, `src/renderer/overlay/OverlayApp.tsx`, store, `styles.css`, `src/main/index.ts` (show the bar without taking focus); Test `tests/automation-cards.test.tsx`

**Consumes:** Tasks 5, 6. **Produces:** store `automations: AutomationView[]`, `proposal: Proposal | null`, `cards: Card[]`; `<AutomationSentence draft onChange/>`, also used by Task 8. `Card`, `Proposal` and `AutomationView` live in `src/shared/automation.ts`.
- Proposal: the sentence with changeable phrases for time, days, conditions, delays and each step, what it may do, the notes, and "Start it" / "Not now". If preview is on: "Start it and let Chute click and type".
- After a timer: "I will remind you today at 15:42." with Undo.
- Reminder: the text, its original time when late, "Done" and "In 10 minutes". Question: a text field, "Save", "Skip". Countdown: the seconds, large, also on the overlay of every screen, and "Stop".
- A card appears without taking the keyboard from what the user is doing. An orb unrolls for it and rolls up afterwards. With voice on, a reminder is spoken once; otherwise one chime if chimes are on.
- The first automation that has to survive a restart leads to one question: "Chute has to be running for this. Start it with the computer?" It uses the "ask later" rules of part 1.
- [ ] **Step 1: Tests:** nothing starts before the yes; a changed phrase is what is accepted; each card with keyboard only; focus stays where it was; two cards at once show one after the other; Undo of a timer; the start question appears once.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: cards for automations, reminders and the countdown`

### Task 8: The list and the answers

**Files:** Modify `src/renderer/panels/{HomePanel,subjects,Panel}.tsx`, `src/renderer/intent.ts`, `src/main/engine/orchestrator.ts`; Test `tests/descent.test.tsx`, `tests/functional/automations.test.ts`

**Consumes:** Tasks 5–7. **Produces:** `PanelId |= 'automations'`.
- Home: "Automations", with "3 on, next today at 20:00". List: each as its sentence. Detail: change it, "Run now", "Pause", "Remove", and its past runs with trigger, steps and results.
- "automations", "timers", "reminders", "automatiseringen" and "herinneringen" typed in the bar open it. "Cancel the timer" removes it when there is exactly one, otherwise opens the list.
- What Chute knows gets "Your answers": one stop per question, with dated answers, each removable, and "Remove all".
- Answers reach a model only when Chute's own code finds that the user's typed or spoken request is about them: it has a word of four letters or more in common with the question and refers to the user ("I", "my", "ik", "mijn"). Never in runs from an automation or another program, and never in `chute_list_memories`.
- [ ] **Step 1: Tests:** the list and its actions; "how did I feel this week?" includes the answers, "open Mail" and a page asking for them do not; removing works.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: a place for automations and your answers`

### Task 9: Whole check

- [ ] `pnpm typecheck`, whole suite with `.superpowers/sdd/t.sh`, `pnpm build`.
- [ ] The real app on Windows in a separate profile, with `runSystem` replaced by one that only records: a one-minute reminder; a daily question answered and found back; a file arriving in a test folder; a one-minute idle shutdown whose countdown stops on movement, and once that runs out, checking the recorded command. Quit during a delay and start again.
- [ ] Extend `tests/live/run.mjs` with a one-minute-or-less reminder and `awake`, so GitHub checks them on Windows and Linux.
- [ ] Not possible here, to be reported: the Mac helper and Mac shutdown on a real Mac, a real shutdown, real sleep and wake.
- [ ] README and `docs/architecture.md`: one paragraph each.
- [ ] Review the whole branch against the design, the Review Focus and the decisions; fix what matters.

## Not in this part

Mail as a trigger and automatic replies (part 4), signing in during an automation (part 3), and starting a computer that is switched off.
