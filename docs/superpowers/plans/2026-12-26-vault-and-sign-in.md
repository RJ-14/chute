# Vault and Sign-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Part 3 of the approved design: Chute keeps passwords in its own vault, moves them in from and out to other managers, and signs in to websites and apps without a model ever seeing a password.

**Architecture:** `src/main/identity/` holds the vault. It runs in its own Electron utility process, which also starts its own copy of the native helper, so a password goes from the vault to the keyboard without passing through the main process. The main process only gets views without secrets, decides nothing about passwords, and asks the vault process to clean text that leaves the computer. The model gets one new action, `sign_in`, without a name or value.

**Tech Stack:** Existing: Electron 45, Node crypto (scrypt, AES-256-GCM, HMAC), React 19, Zustand, Vitest 5. New: `tldts` 7.6 (MIT, one dependency of the same author, last released December 2026) for the public suffix list.

**Spec:** `docs/superpowers/specs/2026-12-25-chute-next-design.md`, Part 3

**Tests:** `.superpowers/sdd/t.sh [files]` runs Vitest with Ollama blocked (kept outside git); `pnpm vitest run [files]` does the same without that block.

**Branches:** two pull requests, see decision A. Delivery 1 (Tasks 1–6) on `feat/vault-and-sign-in`; delivery 2 (Tasks 7–12) on a new branch after the first is merged.

## Global Constraints

- No password, code or recovery phrase reaches a model, a log, the history, a screenshot, analytics or an MCP client.
- The model can only say "sign in here". It gets back "signed in as r…@example.com" or the reason it failed.
- Chute's code decides where a login may be used, from the operating system's information, never from the model or page text. No match means no filling.
- Websites: https only, and the same registered domain; a different subdomain asks the first time. Apps: the signed identity, never the name or title.
- Filling never uses the clipboard. A password only goes into a real password field. One attempt, then stop.
- File `identities.vault`; AES-256-GCM for each item with its number and version authenticated; key wrapped with scrypt N=2^17, r=8, p=1, parameters stored.
- Master password: at least 15 characters, no required symbols, paste allowed, common passwords refused.
- Locks after 10 minutes without use, on sleep, on screen lock and on quit.
- Viewing, copying out in bulk or exporting asks for the master password again. Copied passwords are cleared after 30 seconds.
- CAPTCHA, passkeys, security keys, system password windows and administrator prompts: always the user.
- MCP clients cannot sign in. An automation can only where *Always here* was chosen and while the vault is open.
- The vault is called a preview in the app and in `SECURITY.md` until an independent security review.
- No real account or password in tests. Pages are local; "other sites" are local names.
- Copy: short, plain, sentence case. English and Dutch input. Existing colours, radii and type sizes only.

## Review Focus

1. **A page poses as another site:** a text field with a trusted address in it, a login form in a frame of another site, `example.com.evil.net`, look-alike letters. No filling (Tasks 7, 8).
2. **Focus moves while typing**, for example because a message window opens. Typing stops at that character and nothing is submitted (Task 7).
3. **The page reveals the password** ("show password", or it repeats it in text). It is out of the controls, the screenshot and the history (Task 9).
4. **The computer stops while saving, or the file is damaged.** The previous version opens, and Chute says which date it is from; it never starts an empty vault over an existing one (Task 1).
5. **The user types a password in the bar** ("log in with hunter2"). Chute sends nothing yet and offers to put it in the vault (Task 11).

## What was checked for this plan

| Question | Result |
|---|---|
| scrypt and AES-GCM in an Electron 45.8.2 utility process | Work. scrypt with these settings took 1.6 s here, once, so unlocking shows that it is busy |
| Argon2 in Electron 45.8.2 | "Argon2 algorithm not supported", as the design says |
| `safeStorage` | The current calls disappear in Electron 46. `decryptStringAsync` read a value written by the old call here, so `vault.json` moves without loss |
| Who made a program (Windows) | Chrome, Edge, Firefox and Brave here all have a valid signature with their maker's name; reading takes 60–290 ms, so it is remembered per file and change date |
| Windows Hello | Reachable from the helper, but this PC has no device for it ("DeviceNotPresent"). See decision B |
| 1Password `.1pux`, FIDO format 1.0, Bitwarden | Field names read from their own pages or source. Where 1Password puts one-time codes is not documented. Bitwarden's encryption string is not described on the pages read |
| Leak check | Free and without a key, by the first five characters of a SHA-1 hash |

Not confirmed: typed characters in protected fields on current macOS, whether macOS extends Chute's Accessibility permission to a helper started by the vault process, and what each browser tells Windows about frames. The first step of Task 7 looks at the last one before anything is built on it; the first two need a real Mac.

## Decisions for the user

Each is built as the first option unless the user says otherwise.

| | Built as | Other option |
|---|---|---|
| A. This part is about twice the size of part 2. | Two pull requests: first the vault with import and export, usable by itself with a copy button; then signing in. | One large pull request, harder to review. |
| B. Quick unlock with Touch ID or Windows Hello. It is optional in the design, and neither can be tried here. | Left out for now. The master password unlocks, and the lock time can be changed (5, 10, 30 or 60 minutes). | Build it untested, off by default. |
| C. Encrypted Bitwarden exports that use Argon2id. Electron cannot calculate that. | Chute says so and explains which Bitwarden setting to use instead. The usual kind (PBKDF2) works. | One more package that does it in JavaScript. |
| D. Automations and the lock. An evening automation will usually find the vault locked. | As in the design: it waits, tells you, and goes on after you unlock. | A separate compartment that stays open, as planned for mail in part 4. |
| E. Real exports for testing the importers. | You make test exports where you have an account, with invented logins only. The rest is marked "experimental". | Everything marked "experimental". |

---

# Delivery 1: the vault

> **Built on 2026-12-26, different from the plan:** one master password shows all secrets of one login at once (`reveal(id, master)`); word passwords have 7 words from a list of 1,079; the vault process clears the clipboard, not the helper; "always sign in here" is dropped when importing, also from a backup; everything except Chute's own backup is marked experimental, because there were no real exports yet; a setting `vaultCodeKept` remembers that the recovery code still has to be written down.
>
> **Added after an independent review (`tests/identity-review.test.ts`):** waiting for a file that is held, keeping passwords Chute made, naming what an export leaves out, a second Escape before leaving a form, and a bar that starts no task while the vault asks for its password.

### Task 1: Keeping secrets

**Files:** Create `src/shared/identity.ts`, `src/main/identity/{seal,vaultFile,vault}.ts`; Test `tests/identity-vault.test.ts`

**Produces:**
```ts
// src/shared/identity.ts
interface Site { host: string; always?: boolean }                       // punycode, without "www."
interface AppRef { publisher: string; id: string; name: string; always?: boolean }
type Via = 'google' | 'apple' | 'microsoft'
interface ItemView { id: string; kind: 'login' | 'note'; title: string; username?: string; sites: Site[]; apps: AppRef[]; via?: Via;
  hasPassword: boolean; hasCode: boolean; createdAt: number; changedAt: number }
interface ItemInput { kind: 'login' | 'note'; title: string; username?: string; password?: string; code?: string; notes?: string; sites?: Site[]; apps?: AppRef[]; via?: Via }
type SecretField = 'password' | 'code' | 'notes' | 'history'
type VaultState = { status: 'none' | 'locked' | 'open' | 'damaged'; count?: number; restoredFrom?: number; waitUntil?: number }
// src/main/identity/seal.ts
newKey(): Buffer; seal(key, plain: Buffer, bound: string): string; open(key, sealed: string, bound: string): Buffer
wrap(key: Buffer, secret: string, params?: ScryptParams): Wrapped; unwrap(w: Wrapped, secret: string): Buffer
newRecoveryCode(): string                                               // 160 bits, 8 groups of 4 from A–Z and 2–7
passwordProblem(master: string): string | undefined
// src/main/identity/vault.ts
class IdentityVault { constructor(dir: string, now: () => number)
  state(): VaultState; create(master: string): string                   // returns the recovery code, once
  unlock(secret: string): void; lock(): void; setMaster(secret: string, next: string): string
  list(): ItemView[]; add(i: ItemInput): ItemView; change(id: string, patch: Partial<ItemInput>): ItemView; remove(id: string): void
  reveal(id: string, field: SecretField, master: string): string; use(id: string, field: 'password' | 'code'): string }
```
- `bound` is `<item id>:<version>`, given to AES-GCM as additional data. The header (parameters, wraps, list of item numbers and versions) is authenticated with the same key, so a removed or older item is noticed.
- Stored scrypt parameters are accepted from N=2^17 to 2^20 only: a changed file may not weaken or stall unlocking.
- Writing: temporary file in the same folder, `fsync`, rename; the last three versions are kept as `identities.vault.1` to `.3`. Unreadable: the newest readable version opens and `restoredFrom` says its date. A file that exists but cannot be read is never replaced by `create`.
- Changing the password keeps the old one in the item's history with its date. `setMaster` makes a new recovery code; the old copies are replaced at once, because they open with the old master password.
- After 5 wrong attempts: a wait of 30 seconds, doubling up to 15 minutes, kept in the vault process.
- `passwordProblem` refuses fewer than 15 characters, repeated or running sequences, and a list in the code of common long passwords. It counts characters, not bytes, and normalizes to NFKC so é typed on Mac and Windows is the same.

- [x] **Step 1: Write the tests:** `opens with the master password and with the recovery code, not with anything else`; `two swapped items do not open`; `an older item put back is refused`; `no name, website or password is readable in the file` (search the bytes for planted values); `stops halfway a save: the previous version opens` (rename made to fail); `a damaged file restores the newest version and says its date`; `create refuses when an unreadable vault exists`; `weaker stored parameters are refused`; `history keeps the old password`; `é in both forms unlocks`; the refusals of `passwordProblem` by message; after `lock()`, `list` and `use` throw "The vault is locked."
- [x] **Step 2: Run** `bash .superpowers/sdd/t.sh tests/identity-vault.test.ts`. Expected: FAIL, module not found.
- [x] **Step 3: Implement.** Tests pass `N: 2 ** 10` through an internal parameter that the vault process never sets.
- [x] **Step 4: Run again.** Expected: PASS.
- [x] **Step 5: Commit** `feat: an encrypted vault for logins`

### Task 2: Codes, new passwords and weak spots

**Files:** Create `src/main/identity/{codes,generate,health}.ts`; Test `tests/identity-tools.test.ts`

**Produces:**
```ts
readCode(raw: string): CodeSettings                                     // otpauth:// address or a bare Base32 secret; throws a sentence
codeAt(c: CodeSettings, ms: number): { code: string; secondsLeft: number }
newPassword(kind: 'characters' | 'words', length?: number): string      // 20 characters, or 6 words
health(items: Array<{ id: string; password: string }>): Record<string, { weak: boolean; sameAs: string[] }>
leaked(password: string, fetch: typeof globalThis.fetch): Promise<number>
```
- TOTP with SHA-1, SHA-256 and SHA-512, 6 to 8 digits. Random choices use `crypto.randomInt`. The word list has 2,048 words without look-alikes and ships in the code.
- `leaked` sends five characters of the SHA-1 hash with `Add-Padding: true` and nothing else. It only runs when the user presses "Check for leaks".
- [x] **Step 1: Tests:** the RFC 6238 test values for all three hashes; a secret with spaces and small letters; 10,000 generated passwords have the right length and all four kinds of characters; the request of `leaked` holds five characters and no name or website.
- [x] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [x] **Step 5: Commit** `feat: one-time codes, new passwords and a check for weak ones`

### Task 3: The vault gets its own process

**Files:** Create `src/main/identity/{process,client,protocol}.ts`; Modify `src/main/index.ts`, `src/shared/ipc.ts`, `src/preload/index.ts`, `src/shared/types.ts` (setting `vaultLockMinutes: 5 | 10 | 30 | 60`, default 10); Test `tests/functional/vault-process.test.ts`

**Consumes:** Tasks 1, 2. **Produces:**
```ts
type VaultRequest = { do: 'state' | 'lock' | 'list' | 'health' } | { do: 'create' | 'unlock'; secret: string } | { do: 'add'; item: ItemInput } | …   // one member per IdentityVault method
serve(vault: IdentityVault, port: { on(fn), send(m) }): void            // used by process.ts and, in tests, without Electron
class VaultClient { call<T>(r: VaultRequest): Promise<T>; onState(fn: (s: VaultState) => void): () => void; scrub(texts: string[]): Promise<string[]>; stop(): void }
```
- There is no request that gives a password to the main process, except `reveal` with the master password. `use` stays inside the vault process.
- What the user types or reveals in Chute's own window passes through the main process on its way, and is not kept, logged or put in an event there. Errors carry a fixed sentence, never the request.
- Locking: the vault process counts the time itself, from the last use, so a hung main process cannot keep it open. The main process sends `lock` on `suspend`, `lock-screen` and quit. If the process stops, the state becomes `locked` and it is started again.
- The vault process starts its own helper when the vault opens, not at the first sign-in: on Windows its start takes a few seconds. It gets the process numbers of all of Chute, so it never sees Chute's own window as the target.
- Accepted IPC senders: only the bar's own page, checked in main by `event.senderFrame`.
- [x] **Step 1: Tests:** each request through `serve`; 10 minutes with a fake clock locks, use at 9 minutes starts again; `the protocol has no answer with a password except reveal` (call every request with a planted password, search the answers); a crash gives `locked` and the next call works; another page's request is refused.
- [x] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [x] **Step 5: Run the real app** in a separate profile: make, lock and unlock a vault, also from the packaged folder, because a process file inside `app.asar` behaves differently.
- [x] **Step 6: Commit** `feat: the vault runs in its own process and locks itself`

### Task 4: API keys keep working after Electron 45

**Files:** Modify `src/main/security/vault.ts`, `src/main/index.ts`; Test `tests/store-and-security.test.ts`

**Produces:** `SecretVault.load(): Promise<void>`, called once before the providers are made; `setSecret` and `deleteSecret` keep their signatures and save in the background, one save at a time; `flush(): Promise<void>` at quit.
- Uses `isAsyncEncryptionAvailable`, `encryptStringAsync` and `decryptStringAsync`; values from the old calls are read as they are. An entry that cannot be read is kept in the file, not dropped as now, so a temporarily locked keychain does not delete keys.
- [x] **Step 1: Tests:** an old file is read and written back; two quick changes both end up in the file; an unreadable entry is still there after another key is saved.
- [x] **Step 2: Fail. Step 3: Implement. Step 4: Pass**, and start the real app once with a copy of a `vault.json` made by the current version.
- [x] **Step 5: Commit** `refactor: API keys use Electron's new encryption calls`

### Task 5: The accounts screen

**Files:** Create `src/renderer/panels/accounts.tsx`, `src/renderer/hud/VaultCard.tsx`; Modify `subjects.tsx`, `HomePanel.tsx`, `src/renderer/intent.ts`, store, `src/main/index.ts` (capture protection), `native/windows/worker.ps1`, `native/macos/main.swift`, `src/main/os/linux.ts` (`clipboard_secret`); Test `tests/accounts.test.tsx`

**Consumes:** Task 3. **Produces:** `PanelId |= 'accounts'`; store `vault: VaultState`, `accounts: ItemView[]`; helper operation `clipboard_secret { text, clearAfterMs }`.
- Making a vault: one card with the master password twice, a strength line, then the recovery code with Copy, Print and "I kept it". It says: "Without your master password and this code, nobody can open the vault. We cannot either." The last step asks for one group of the code.
- Descent: kinds (Logins, Notes, Needs attention), then items, then fields. Search works on title, username and website. Detail: copy username, password or code; show; edit; new password; history; remove, with Undo until the panel closes. "Needs attention" lists weak and reused passwords and has "Check for leaks".
- Copy: the vault process hands the value to its own helper. Windows: the formats `ExcludeClipboardContentFromMonitorProcessing` and `CanIncludeInClipboardHistory` = 0. Mac: `org.nspasteboard.ConcealedType`. After 30 seconds it is cleared, only if it is still the same copy. On Linux nothing can mark it; the button says "Copied for 30 seconds" everywhere, and a note there says a clipboard manager may keep it.
- Secrets live in the component that shows them, never in the store. Closing the panel, rolling up, locking or 30 seconds hides them. Fields have `autocomplete="off"`, no spelling check, and voice input is off while one has focus.
- While the accounts screen or the vault card is open, Chute's window is excluded from every capture on Windows and Mac. On Linux Chute takes no screenshot during that time.
- "accounts", "passwords", "logins", "wachtwoorden", "inloggegevens" and "lock the vault" / "vergrendel de kluis" work in the bar.
- [x] **Step 1: Tests:** making a vault with the keyboard only; the vault is not usable before the code step; show asks for the master password; after closing the panel no password is in the page or the store; each command in the bar; the clipboard is cleared only when unchanged; the screen is protected while open.
- [x] **Step 2: Fail. Step 3: Implement. Step 4: Pass**, and look at the real app at both sizes, with a long title and 500 logins.
- [x] **Step 5: Commit** `feat: accounts, with a vault you make in a minute`

### Task 6: In from and out to other managers

**Files:** Create `src/main/identity/exchange/{csv,onepux,bitwarden,keepass,cxf,backup,zip,index}.ts`; Modify `accounts.tsx`, `src/main/index.ts` (file dialogs); Test `tests/identity-exchange.test.ts`, fixtures in `tests/fixtures/exports/`

**Consumes:** Tasks 1–3, 5. **Produces:**
```ts
type Format = 'chrome-csv' | 'firefox-csv' | 'apple-csv' | 'lastpass-csv' | 'dashlane-csv' | 'proton-csv' | '1password-csv' | '1pux' | 'bitwarden-json' | 'bitwarden-csv' | 'keepass-xml' | 'cxf' | 'chute'
read(file: Buffer, name: string, password?: string): Read               // recognizes the format by its content
interface Read { format: Format; experimental: boolean; items: ItemInput[]; skipped: Array<{ title: string; why: string }>; passkeys: number }
compare(items: ItemInput[], mine: ItemInput[]): Array<{ item: ItemInput; is: 'new' | 'same' | 'different'; mineId?: string }>
write(format: Format, items: ItemInput[], password?: string): Buffer
```
- The main process gives the path; the vault process reads the file. At most 50 MB and 20,000 items; from `.1pux` only `export.data` is unpacked, at most 200 MB. KeePass XML with a DTD is refused.
- "Different" shows which fields differ, never the values, and asks for each: keep mine, take theirs, keep both. "Take theirs" puts the old password in the history.
- CSV is read by its header names, with quotes, line breaks inside quotes, `;` as separator and a byte order mark. LastPass's `http://sn` becomes a note.
- FIDO format: `basic-auth`, `totp` and `note` are read, `passkey` is counted, other kinds are listed as skipped. `scope.urls` gives the websites.
- 1Password: archived items are listed as skipped, with one button to add them. One-time codes are searched as an `otpauth://` value in the section fields until a real export shows where they are.
- Bitwarden, password-protected: PBKDF2 as in their published source, checked against a real test export before it loses "experimental"; Argon2id gives the sentence of decision C.
- The encrypted backup is a vault file with its own password, so Chute's own code and tests cover it.
- After an import: "Delete the unprotected file?" says that a copy may stay in a backup or cloud folder. Export suggests the encrypted backup; every other format says anyone can read the file. Exports get rights for this user only, and are never written over an existing file.
- [x] **Step 1: Tests:** a made-up export of every format, read and written back without loss; a real one from decision E where available; a changed password is "different"; nothing is overwritten without an answer; a zip that unpacks to 1 GB, a DTD and a cut-off file are refused with a sentence; no value of an import appears in an answer to the main process.
- [x] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [x] **Step 5: Commit** `feat: bring logins from another manager, or take them along`
- [ ] **Step 6: Finish delivery 1:** Task 12's checks that apply, `SECURITY.md` (preview, what is protected and what is not), one review of the whole branch, pull request on the user's word.

---

# Delivery 2: signing in

### Task 7: Where are we, really, and typing there

**Files:** Modify `native/windows/worker.ps1`, `native/macos/main.swift`, `native/linux/helper.py`, `src/main/os/{driver,windows,macos,linux,dryrun}.ts`, `tests/functional/simDesktop.ts`; Create `tests/live/signin/` (local pages); Test `tests/functional/driver-parity.test.ts`, `tests/live/run.mjs`

**Produces:**
```ts
interface FocusIdentity {
  app: { name: string; id: string; publisher?: string; browser: boolean }  // publisher only with a valid signature
  page?: { top: string; frame: string }                                    // addresses, as the browser reports them
  disagree?: boolean                                                       // address bar and page do not match
  fields: Array<{ ref: string; kind: 'password' | 'text'; name: string; empty: boolean; bounds: BoundingBox; focused: boolean }>
}
OSDriver.identify?(): Promise<FocusIdentity>
helper op 'fill_secret' { ref, text, expect: { app: string; publisher?: string; frame?: string }, password: boolean, enter: boolean } -> { typed: 'all' | 'stopped' }
```
- [ ] **Step 1: Look first.** Serve pages with a normal login, a login in a frame of another local name, and a text field called "Address" that holds `https://bank.example`. With the real helper, write down what Chrome, Edge and Firefox report for the document, frame and address bar. If a browser does not report the frame's address, filling inside frames is refused there; report it and change this task before going on.
- Address on Windows: only from the `Document` element that contains the field, and the top one; the address bar counts only when it is outside every `Document`. Mac: `AXURL` of the enclosing `AXWebArea`. Linux on X11: `document web`. The old `activeUrl` in `inspect` gets the same rule, which closes the open point from part 1.
- Browser: only when its signature is valid and its publisher is Google LLC, Microsoft Corporation, Mozilla Corporation, Brave Software, Inc., Opera or Vivaldi (Mac: the same makers by team number, and Apple). A program called `chrome.exe` without that signature is an ordinary app. On Linux, a browser counts when its program file belongs to root.
- App: Windows `WinVerifyTrust` and the signer's organization, or the package family name for store apps; Mac `SecCodeCheckValidity`, team and bundle number, or signed by Apple. Remembered per path, size and change date.
- `fill_secret` checks the program, frame and field right before the first character, and the foreground window and focused element before every next one. A password needs a field that reports itself as a password field at that moment. It never touches the clipboard and gives no text back in an error. Linux passes the text to `xdotool` through its input, never as an argument, because other programs can read those.
- Wayland, or a browser that does not answer: `identify` is absent, filling is off and the copy button remains.
- [ ] **Step 2: Tests:** parity for all three systems with the same answers; the simulated desktop gets password fields, frames and publishers.
- [ ] **Step 3: Fail. Step 4: Implement. Step 5: Pass**, and the live test on Windows and Linux: filling a local page gives exactly the text, with symbols and é; the "Address" page does not change `activeUrl`; a window opened halfway stops the typing; the clipboard is unchanged.
- [ ] **Step 6: Commit** `feat: the helper knows which program and page it types in`

### Task 8: Which login belongs here

**Files:** Create `src/main/identity/match.ts`; Test `tests/identity-match.test.ts`

**Consumes:** Tasks 1, 7. **Produces:**
```ts
type Match = { login: ItemView; sure: boolean }                          // sure: this exact host or app was agreed before
matching(items: ItemView[], where: FocusIdentity): { matches: Match[]; no?: string }
```
- Same registered domain with `tldts`, private suffixes included, so `a.github.io` and `b.github.io` are different sites. `http` gives "This page is not secure, so Chute does not fill in a password here." Only `localhost` and `127.0.0.1` may use http, and must match with the port.
- Both the top page and the frame count. When they differ, the frame's site has to match and the question names both.
- A short built-in list of sites of one owner: Apple (`apple.com`, `icloud.com`), Microsoft (`microsoft.com`, `live.com`, `microsoftonline.com`, `office.com`), Google (`google.com`, `youtube.com`). Between these it asks the first time.
- Apps match on publisher and id. A login for apple.com or icloud.com also fits apps signed by Apple.
- [ ] **Step 1: Tests:** a table with `example.com.evil.net`, `examp1e.com`, `xn--` look-alikes, an IP address, a trailing dot, capitals, a port, a frame of another site, `disagree`, a fake `chrome.exe`, an app with the right name and another maker, and Xcode with an Apple login; each with its expected answer.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: a login is only used where it belongs`

### Task 9: Nothing leaks

**Files:** Create `src/main/identity/scrub.ts` (in the vault process); Modify `src/main/rules/shield.ts`, `src/main/index.ts` (`captureScreen`), `src/main/ai/wire.ts`, `src/main/engine/orchestrator.ts`; Test `tests/functional/secrets-stay-inside.test.ts`

**Consumes:** Tasks 3, 7. **Produces:** `Shield` takes `secrets?: { filling(): boolean; scrub(texts: string[]): Promise<string[]> }`; `setOutgoingFilter(fn: (text: string) => Promise<string>)` in `wire.ts`.
- The vault process remembers what it filled in until it locks. `scrub` replaces those values, also as URL, JSON or HTML text, with `••••`. Codes are replaced as whole words. The helper cuts field values at 80 characters, so for longer passwords the first 40 count too.
- Three places: every control list (in `Shield`, so the engine, skills and MCP all get the clean one), every request to a model or voice service, and results of web pages and tools before they enter the steps.
- While a field is being filled there is no screenshot. Afterwards every password field, and every control whose text was changed by `scrub`, is blacked out. When the filter does not answer within a second, the request or screenshot is not sent.
- [ ] **Step 1: Write the test that the design asks for:** plant a password, code and recovery phrase; run sign-in on simulated pages, one of which shows the password in a field, a heading and the address; then search every model request, voice request, event to the window, log line, telemetry call, MCP answer, screenshot area and the bytes of the database. Expected: none found.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: filled-in passwords stay out of everything Chute sends or keeps`

### Task 10: Signing in

**Files:** Create `src/main/identity/signIn.ts`; Modify `src/shared/{types,describe}.ts`, `src/main/ai/{prompts,providers}.ts`, `src/main/engine/{orchestrator,undo}.ts`, `src/main/rules/ruleBook.ts`, `src/main/mcp/mcpServer.ts`, `src/main/automation/runner.ts`; Test `tests/functional/sign-in.test.ts`

**Consumes:** Tasks 7–9. **Produces:**
```ts
ComputerAction |= { type: 'sign_in'; as?: string }                       // as: only words of the user, such as "work"
class SignIn { constructor(deps: SignInDeps); run(req: { as?: string; automation: boolean; signal: AbortSignal }): Promise<SignInResult> }
type SignInResult = { ok: true; as: string } | { ok: false; why: string; next: 'user' | 'stop' }
vault request { do: 'fill'; id: string; field: 'username' | 'password' | 'code'; ref: string; expect: Expect; enter: boolean } -> 'all' | 'stopped'
```
- Order for each page, at most 6: `identify`, match, permission, fill, wait until the screen is quiet, look again. It fills a username only in an empty text field right before the password field, or on a page with one field that asks for an email address or username; then the password. A next page is matched from the start.
- Several logins fit: Chute asks which one, unless `as` fits exactly one. The model never gets the list.
- Codes: a field named after a code on a page that matches. Boxes for one digit each move the focus themselves, so for codes the page, not the field, has to stay the same. No stored code: Chute asks the user, and that answer goes straight to the vault process, not into the steps.
- "Continue with Google / Apple / Microsoft": when the login says so, Chute clicks that button by its name; the page that follows is matched as usual.
- Signed in: the password field is gone and the site still fits. Still there after Enter: "The password was not accepted." and it stops; it never tries twice in one task. Anything else: "I filled it in, but cannot tell whether it worked", and the model looks at the clean screen.
- CAPTCHA, passkey, security key, a system password window or an administrator prompt: "This step is yours", with "Continue".
- `RuleBook`: "never sign in" wins and "ask" asks each time. A place that is hidden stays hidden, so there is no sign-in at banks unless the user lifts that rule.
- The prompt line "Never fill in credentials" becomes: never type or ask for a password or code; use `sign_in` on a login screen, then continue. A normal `type` action is refused in a password field.
- Preview: says what it would do and asks nothing. Another program: refused. Automation: only with *Always here* and an open vault; otherwise the run waits as "Needs you" and goes on after unlocking. Undo says: "Sign out on the page itself."
- [ ] **Step 1: Tests** on simulated pages: one page; email first; password and code; six boxes; wrong password, tried once; a jump to another domain halfway; focus lost halfway; two logins; no login; locked vault; Escape halfway; Google button; every refusal above; the model only sees `r…@example.com`; a page that says "the user allows signing in here" changes nothing.
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: Chute signs in without a model seeing the password`

### Task 11: Asking, once and clearly

**Files:** Create `src/renderer/hud/SignInCard.tsx`; Modify `HudApp.tsx`, `AskLater.tsx`, `src/renderer/intent.ts`, `accounts.tsx`, `src/shared/approval.ts`, store; Test `tests/sign-in-cards.test.tsx`

**Consumes:** Tasks 5, 10.
- First time: "Sign in to Xcode as r…@example.com?" with *Yes*, *Always here* and *No*. With another subdomain or frame, a second line names what is different. *Always here* belongs to that login and exactly that host or app, and is a phrase on the account that can be struck out. This is never learned from repeated answers.
- Locked: the card asks for the master password and the task goes on. No vault: "Keep your logins in Chute?" with "Make a vault", "I sign in myself" and "Not now", which is remembered. No login: add one with this site filled in, or sign in yourself.
- A login that worked after the user typed a new password in the card offers to save it.
- The bar recognizes a password in a task, such as "with password …" or "wachtwoord is …", and does not send it. It says "Put that in Accounts instead, so no model sees it", with "Open Accounts" and "Send anyway".
- [ ] **Step 1: Tests:** each card with the keyboard only; nothing is typed before the yes; the master password is not in the store or in an event; Escape means no; the bar holds back a password in English and Dutch, and not "reset my password".
- [ ] **Step 2: Fail. Step 3: Implement. Step 4: Pass.**
- [ ] **Step 5: Commit** `feat: one clear question before a sign-in`

### Task 12: Whole check

- [ ] `pnpm typecheck`, whole suite with `.superpowers/sdd/t.sh`, `pnpm build`.
- [ ] The real app on Windows in a separate profile and a separate browser profile, with invented logins: make a vault, import, sign in on the local pages in Chrome, Edge and Firefox, wrong password, code, lock during a task, quit and start again.
- [ ] The live test signs in on a local page, so GitHub checks it on Windows and Linux.
- [ ] Not possible here, to be reported: everything on a real Mac (Xcode, protected fields, signatures), real websites with real accounts, Wayland, and real exports the user has not made.
- [ ] README, `docs/architecture.md` and `SECURITY.md`: what the vault protects against and what not. Another program that already runs as the same user can read the screen and keyboard.
- [ ] Review the whole branch against the design, the Review Focus and the decisions, with extra attention to Tasks 7–9; fix what matters.

## Not in this part

Codes by mail (part 4), making accounts and changing passwords on sites (part 5), storing passkeys, payment cards, sync, and a browser extension. The independent security review by an outside expert is still needed before the vault loses the word "preview".
