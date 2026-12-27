# Permissions Implementation Plan


**Goal:** Five levels of freedom and rules for folders, files, features and devices, enforced in one place.

**Architecture:** `shared/permissions.ts` holds the table and decides, without knowing about screens. `main/permissions/needs.ts` works out what one action touches. `main/permissions/permissions.ts` joins them with the saved rules and the level that counts now. The engine asks it before every action, next to the app rules.

**Tech Stack:** TypeScript, Electron, React, Zustand, Vitest. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-27-permissions-design.md`

## Global Constraints

- Levels, in order: `safe`, `sensible`, `leash`, `permissive`, `god`. Start: `sensible`. `god` is never saved.
- Only the settings window raises a level or loosens a rule.
- God mode: one hour, or until turned off; never for automations and other programs; the user's own "never" rules hold.
- A model is told what was refused, never asked to decide.
- The repository is public: no private paths or names in tests.
- Texts on screen in plain English, as sentences.

## Rulings on the design

- **Changing files at Safe** is asked each time also in a folder with "open and change". Otherwise that cell of the table could never happen.
- **"Other apps"** are asked about only when a file is plainly involved: a window to open or save, Ctrl+S, or a Save button. Asking once for every app would make Sensible unusable.
- **A terminal** is asked about when a command is sent off, not at every key.
- **Shutting down** already counts down in view with a button to stop it. That is the question; there is no second one.
- **Saving in an app that does not show the folder** is asked about once per app, and "Always" is remembered for that app.
- **Automations** were approved when they were made, so at run time only "never" stops them.

## Review Focus

- A path that hides where it goes (`..`, a link, `C:\PROGRA~1`, other capitals, `file://`): decided on the real folder.
- A folder whose name starts like another (`Tax` and `Taxes`): no match.
- A tool that gets a path deep inside its arguments: found.
- God mode ending halfway through a task: the next action is asked about.
- Settings saved by an older version, or damaged: Sensible.

---

### Task 1: The table and the rules

**Files:** Create `src/shared/permissions.ts`; test `tests/permissions.test.ts`

**Produces:**
- `type Level`, `type SavedLevel = Exclude<Level, 'god'>`, `LEVELS: Array<{ id: Level; name: string; note: string }>`, `stricter(a: Level, b: Level): Level`
- `type Topic = 'open' | 'app' | 'change' | 'tool' | 'command' | 'print' | 'send' | 'bin' | 'forGood' | 'pay' | 'wipe'`, `type Says = 'yes' | 'once' | 'ask' | 'never'`, `atLevel(level: Level, topic: Topic): Says`
- `interface PermissionRule { id: string; kind: 'file' | 'feature' | 'device'; target: string; answer: 'never' | 'ask' | 'read' | 'yes'; createdAt: number }`
- `type Need = { kind: 'file'; path?: string; name?: string; change: boolean; drive?: 'usb' | 'networkDrive' } | { kind: 'feature'; id: string; name?: string } | { kind: 'device'; id: string; name?: string }`
- `decideNeed(level: Level, rules: PermissionRule[], need: Need): { says: Says; rule?: PermissionRule }`
- `permissionSentence(rule: PermissionRule): string`

- [ ] Test every cell of the table, the order file > folder > drive > level, the strictest rule in a tie, `Tax` against `Taxes`, "only open", and "never" at God mode.
- [ ] Implement, run, commit.

### Task 2: What an action touches

**Files:** Create `src/main/permissions/needs.ts`, `src/main/permissions/paths.ts`; test `tests/permission-needs.test.ts`

**Consumes:** `Need`. **Produces:** `needsOf(action, screen, places: { documents: string; home: string; typed?: string }): Need[]`, `realPath(path: string): string`, `pathsIn(value: unknown): string[]`, `isTerminal(app: string, title?: string): boolean`, `driveKind(path: string): Promise<'usb' | 'networkDrive' | undefined>`

- [ ] Test saving, opening, tool arguments, file manager, open and save windows, terminals, printing, camera and phone apps.
- [ ] Implement, run, commit.

### Task 3: One place that decides

**Files:** Create `src/main/permissions/permissions.ts`; modify `src/main/rules/ruleBook.ts`, `src/main/security/guardrails.ts`, `src/main/engine/orchestrator.ts`, `src/main/mcp/mcpServer.ts`; test `tests/functional/permissions.test.ts`

**Produces:** `class Permissions { level(): Level; list(); save(input); remove(id); check(action, screen, typed?): Promise<Ruling>; god: { until: number | null } | null; startGod(minutes: number | null); endGod(); lower(level) }`, `interface Ruling { answer: 'yes' | 'ask' | 'never'; reason?: string; question?: string; detail?: string; key?: string; remember?: PermissionRule input }`

- [ ] Test through the engine: refused, asked once, "Always" becomes a rule, asked each time, a program and an automation without God mode, God mode ending during a task.
- [ ] Implement; `confirmRisky` and `guardrailsEnabled` give way to the level. Run, commit.

### Task 4: Settings, carry-over and God mode on screen

**Files:** Modify `src/shared/types.ts`, `ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `src/main/db/store.ts`, `src/renderer/store/useChuteStore.ts`, `panels/HomePanel.tsx`, `intent.ts`, `hud/CommandRow.tsx`, `components/ChuteOrb.tsx`; create `panels/Permissions.tsx`; test `tests/permissions-panel.test.tsx`

- [ ] Test carry-over, choosing a level, the God mode page, adding a rule of each kind, and that typing only makes it stricter.
- [ ] Implement, run, commit.

### Task 5: Everything together

- [ ] Whole suite, type checks, live test in the packaged app when the computer is idle, `docs/architecture.md` and `SECURITY.md` brought up to date, own review of the whole difference.
