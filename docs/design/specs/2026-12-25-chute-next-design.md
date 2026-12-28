# Chute next: one interface, time and events, sign-in and identities

Date: 2026-12-25. Status: approved on 2026-12-25. Parts are built in order, starting with part 1.

## Why

Chute can do a task when asked. The next version should also know when to act, be able to sign in where a task needs it, and stay out of the way: few questions, no settings to hunt for, and answers it remembers.

These requests should work when all parts are done:

| Request | Part |
|---|---|
| Remind me of X when an hour has passed | 2 |
| Ask me how I feel every day at 20:00 | 2 |
| Shut down my computer when nothing has happened for 30 minutes | 2 |
| Sign in to my webmail, or to my Apple account in Xcode | 3 |
| Every time I get an email from Noor, run these commands and reply 5 minutes later | 4 |
| Make an account for me on this site | 5 |

## Approaches

**Interface.** Three were shown as a clickable prototype: Plain words, Altitude and In place. Chosen: a combination. Sentences for safety, app rules, automations and reports; the descent for anything with depth or length. Not taken: rules drawn on the windows themselves, which is the largest build and can be added later on the same rules.

**Passwords.** (a) Only connect to an existing password manager: least risk, but no sign-up and nothing for people without one. (b) Our own vault: works for everyone, and we carry the responsibility. (c) A browser extension: the best view of web pages, but no help in Xcode and one more thing to install. Chosen: (b), with import and export so nobody is locked in. (c) stays possible later.

**Building it.** One large release, or five parts that each work on their own. Chosen: five parts, in the order below. Each gets its own plan, tests and pull request.

## Order

| Part | Delivers | Needs |
|---|---|---|
| 1. Interface, rules and first launch | Descent, sentences, app rules, learning from answers, tour | - |
| 2. Time and computer events | Timers, reminders, schedules, idle, shutdown | 1 |
| 3. Vault and sign-in | Passwords, one-time codes, filling, import and export | 1 |
| 4. Mail events | "When an email arrives, do X, Y and Z" | 2, and 3 for mailbox passwords |
| 5. Identities and sign-up | Profiles, account creation | 3, and 4 for codes by mail |

The finished fixes on `fix/always-there-bar` land first, as their own change.

---

## Part 1. Interface, rules and first launch

### One input, two forms

The bar stays the only entrance. While typing, a line below says what Enter will do: change a setting, open something, make an automation, or start a task. Matching settings happens on the computer with a word index (the current `INDEX` in `Panel.tsx` is its start), without a model.

| Today | Becomes | Form |
|---|---|---|
| Behaviour | Safety and app rules | Sentences |
| Appearance, basic voice | How Chute looks and sounds | Sentences |
| Activity | What Chute did | Descent: result, steps, evidence |
| Knowledge: skills | Skills | Descent: kinds, skills, full instructions |
| Knowledge: memory | What Chute knows | Descent: subjects, facts, where each came from |
| Knowledge: tools | Connected tools | Descent: servers, tools, details |
| Models, keys, advanced voice | Thinking and voice | Descent: current choice, order, all options |
| System, details | This computer | Descent |
| New | Automations | Sentences in a list; descent into past runs |
| New | Accounts | Descent: kinds, logins, fields |

Opening the panel shows the sentences, with the descents as short lines under them ("31 skills", "3 automations"). There is no sidebar.

### The descent

- Three heights: **overview**, **list**, **detail**. The parachute on the left shows the height and can be dragged. Scrolling past the end of a list never changes height by accident; clicking an item goes down.
- Keyboard: Up and Down choose, Enter or Right goes down, Left or Escape goes up. At the top, Escape closes. Escape still stops a running task first.
- Typing filters at the current height, and jumps straight down on a single match.
- Long text opens as a short summary with its headings; one more step down shows everything. Existing text is never shortened in storage.
- Each subject remembers its last height. After a failure, "What Chute did" opens at the failed step.
- With reduced motion, heights switch without movement. The parachute is a labelled slider for screen readers.

### After a task

- A plain answer stays a plain answer. No report is added to it.
- When something changed, the report is a sentence with a phrase per change. Clicking a phrase takes back that change when Chute can undo it; phrases that cannot be undone are not underlined and say why. This needs `UndoJournal` to undo single steps instead of only the whole run.
- Runs with more than five changes show a one-line result and descend into the steps.

### App rules

A rule has an app or website, an ability and an answer. Abilities: look, click and type, send, change or delete, pay, sign in. Answers: yes, ask, never. Read as: "In Mail it asks before sending. In Bank it never looks."

- The engine checks rules, not the model. The check sits in one place, used by normal tasks, automations and the MCP server.
- **Never look** means: no control names, no page address, and its window is blacked out in every screenshot. If its position is unknown, no screenshot is taken. Banking and password manager apps start this way, from a short built-in list of apps and websites. For one that is not on the list, Chute asks the first time it sees a payment or account overview.
- The most specific rule wins; on a tie, the stricter one. General safety settings remain the lower limit.

### Learning from answers

Every approval stores what kind of action it was, the app or site, and for messages the recipient. Never the text.

- After three equal approvals in a row without a change, Chute asks once: "You approved the last 3 replies to Noor in Mail. Stop asking there?"
- Saying no doubles the number needed for that case. A refused or edited action resets the count.
- Learned rules appear as sentences marked "learned", and can be struck out.
- **Always asked, never learned:** paying, permanent deletion, the first sign-in on a new site or app, creating an account, exporting or revealing passwords, sending to a new recipient.
- Learning uses only the user's own answers, never text on a screen or in an email.

### First launch

At most three steps, in the bar itself, under a minute, with Skip always visible:

1. "Hi, I'm Chute. Try one:" with three harmless examples. The user's first real request also counts.
2. The parachute opens on the result, which teaches the descent by using it.
3. "Say or type anything. I stay here at the top." Done.

Skipping never brings the tour back. "Show me around" replays it. People who already use Chute see one line about what is new instead.

Everything else is asked when it is first needed:

| Question | When |
|---|---|
| Accessibility and screen access (Mac) | The first task that needs it |
| May Chute click and type? | The first task that would click. Until then it previews, as now |
| Microphone | The first press on the microphone |
| Choose a model | Only if the automatic test finds none that works |
| Start with the computer | The first automation that has to survive a restart |
| Make a vault | The first login screen |

At most one such question per task, never during typing, and always with a "Not now" that is remembered.

---

## Part 2. Time and computer events

### Form

An automation is: **when** (a time or event), **only if** (conditions), **do** (ordered steps, each with an optional delay), and **what it may do**. It is shown as a sentence with changeable phrases: "Every day at 20:00, ask how I feel."

- The model gets a new `automate` action with structured fields. Date arithmetic is done by Chute, not by the model, and the exact result is shown: "Today at 15:42".
- "In 10 minutes" and similar timers are understood without a model, so they start at once.
- Timers and reminders start immediately, with Undo. Anything that acts is shown first and starts after one yes.
- That yes covers exactly the steps shown, including sending to the people named in them, so those are not asked again at each run. If a step later needs more, the automation pauses and asks. Paying and permanent deletion are asked at every run.
- If Chute is still in preview, the same card asks whether it may click and type. An automation never runs as a silent preview.

### Triggers

Time: once, after a delay, daily, weekly, monthly, every so many minutes (at least 5).
Computer: idle for a time, locked or unlocked, woken, starting Chute, app opened or closed, file added to a chosen folder, power or battery level, network connected.

### Running

- A new command currently cancels the running one (`runCommand` aborts it). Automations need a queue: they never cancel the user's task, and a user's command goes before them.
- Tasks that use the mouse wait until the user has not touched the computer for 20 seconds, or shows "Starting in 10 s" with Wait and Skip.
- Locked screen: reminders and tasks without a screen continue; the rest waits.
- Asleep or switched off: a missed reminder appears on return with its original time. A missed action runs once if less than an hour late, otherwise it is reported as skipped. It never catches up more than once.
- Times are wall-clock times, so 20:00 stays 20:00 when the clocks change. A time that does not exist that day runs at the next valid minute.
- Three failures in a row pause the automation, with the reason.
- Limits: at most 10 steps, 20 runs an hour for each automation, and an automation cannot create another one.
- Chute has to be running. It says so when the first lasting automation is made, and offers to start with the computer.

### Shutdown

Shutdown, restart, sleep and lock become their own action with fixed system calls. The guardrail that blocks typing `shutdown` stays.

"Nothing has happened" means: no keyboard or mouse, no Chute task, and no app keeping the screen awake (such as a video) for 30 minutes in a row. Then a 60-second countdown appears over everything, and any key or movement stops it. Shutdown is never forced: an app with unsaved work can hold it back. It is a one-time request unless the user says "every".

### Questions such as "How do you feel?"

Shown as a small card with free text. Answers are kept on this computer as a dated list under "What Chute knows". They go to a model only when the user asks something about them.

### Storage

New tables `automations`, `automation_runs` and `journal` in the existing database. A run stores what triggered it, the steps and results, never the content of an email.

---

## Part 3. Vault and sign-in

### Rules that hold everywhere

1. No password, code or recovery phrase ever reaches a model, a log, the history, a screenshot, analytics or an MCP client.
2. The model can only say "sign in here". It names no password and gets back only "signed in as r…@example.com" or the reason it failed.
3. Where a login may be used is decided by Chute's code from the operating system's information, never by the model or text on a page.
4. No match means no filling. There is no "fill anyway" for the model.

### Storage

- A separate file, `identities.vault`, not the SQLite database and not the existing `vault.json` (which keeps the API keys).
- A random 256-bit key encrypts each item with AES-256-GCM; the item's number and version are authenticated too, so entries cannot be swapped. Names and websites are encrypted as well.
- That key is wrapped by a key from the master password through **scrypt, N=2^17, r=8, p=1**, with a random salt. The parameters are stored, so they can be raised later. OWASP prefers Argon2id, but Electron 45 rejects it ("not supported", tested here); scrypt is OWASP's next choice and needs no extra package.
- A printed recovery code wraps the same key a second time. Without the master password and the code, nobody can recover the vault, including us. Chute says so when making it.
- Master password: at least 15 characters, no required symbols, paste allowed, common passwords refused. This follows NIST SP 800-63B-4.
- Files are written whole and then swapped, with the last three versions kept.
- Quick unlock with Touch ID or Windows Hello is optional. It stores the key with the system's own encryption. On Windows, other programs running as the same user could reach that, so it is off by default and explained in one sentence.
- Locks after 10 minutes without use, on sleep, on screen lock and on quit. Decrypted values are dropped then. JavaScript cannot guarantee wiping memory, so this is reduction of risk, not proof.

### Filling in

For each sign-in:

1. **Where are we?** A new helper operation, `focus_identity`, returns the program, its signature, the focused field, whether it is a password field, and for browsers the address.
2. **Match.** Websites: https only, and the same registered domain using the public suffix list; different subdomains ask the first time. Apps: the signed identity, not the name or window title. Apple logins may be used in apps signed by Apple, which covers Xcode.
3. **Permission.** The first time: "Sign in to Xcode as r…@icloud.com?" with *Yes*, *Always here* and *No*.
4. **Fill.** A new `fill_secret` operation checks the identity and focus again immediately before typing, types without the clipboard, and stops if anything changed. The password only goes into a real password field.
5. **Check.** Signed in, wrong password, or an extra step.

Two weak spots in today's code have to be fixed for this:

- On Windows, the helper takes the address from the first text field that looks like one, which can be a field inside a web page. A page could then pose as another site. `focus_identity` only accepts the browser's own address bar or the document's address, outside page content, and refuses when they disagree.
- The normal `type` operation pastes text over 60 characters (Mac) through the clipboard, which clipboard history can keep. Filling never does this.

While a password field is filled, no screenshots are made. Afterwards its area is blacked out, and all outgoing text is searched for the used values, in case the page's "show password" reveals them. Chute's own accounts screen is excluded from capture.

### Other steps

- **One-time codes:** stored and generated in the vault (TOTP, RFC 6238).
- **Codes by mail:** from part 4, only for the sign-in that is running, and only from the matching site.
- **Codes by text message or on another device** (such as Apple's): Chute asks for the code and continues.
- **"Sign in with Google, Apple or Microsoft":** remembered per site, as a kind of login.
- **Passkeys and security keys:** left to the system's own window; the user confirms. Chute does not store passkeys in this version, because that needs system-level registration and a properly signed app.
- **CAPTCHA and "are you human":** always the user. Chute does not get around them.
- **System password windows and administrator prompts:** always the user.
- **Wrong password:** one attempt, then stop, so accounts are not locked.

An automation can sign in only where *Always here* was chosen and while the vault is open. Otherwise it waits and tells the user. MCP clients cannot sign in at all. Also, `chute_execute_action` today skips "ask before sending"; part 1 puts it behind the same check.

### Managing

New, search, edit, generate (20 characters, or words), password history, and a check for weak and reused passwords on this computer. A check against known leaks is optional and sends only the first five characters of a hash (Have I Been Pwned). Copied passwords are cleared after 30 seconds and marked so clipboard history skips them, where the system supports that. Viewing or exporting asks for the master password again.

### Import and export

| | Import | Export |
|---|---|---|
| Chrome, Edge, Brave, Firefox, Safari / Apple Passwords, LastPass, Dashlane, Proton Pass | CSV | CSV |
| 1Password | 1PUX, CSV | CSV |
| Bitwarden | JSON, also password-protected; CSV | JSON, also password-protected |
| KeePass | XML 2.x | XML 2.x |
| Others | FIDO Credential Exchange Format 1.0 | same |
| Chute | Encrypted backup | Encrypted backup |

- Import first shows what will happen: new, the same, or different. It never overwrites silently. What cannot be read is listed. Passkeys are skipped and counted.
- Files are read by Chute itself and never shown to a model. Afterwards Chute offers to delete the unprotected file.
- Export suggests the encrypted backup. Other formats warn that anyone can read the file, and need the master password.
- The FIDO file format is a Proposed Standard; the direct transfer between managers is still a draft, so that waits.
- Each importer is tested with a real export made from a test account. Formats we could not test are marked "experimental".

---

## Part 4. Mail events

### Connecting

- Through IMAP with an app password first: Gmail, iCloud Mail, Fastmail and most providers. The app password goes in the vault, in a separate compartment that can stay open for the mail watch while the rest is locked. The user is told this when connecting.
- Outlook.com is moving to Microsoft sign-in only. That needs a free app registration by the owner of Chute and comes second.
- "Sign in with Google" needs Google's review of Chute, because reading mail is a restricted permission. App passwords avoid that wait.
- New mail arrives through a held connection, with a check every 5 minutes as backup. Only mail that arrives after connecting counts, and each message counts once.

### Rules

"When an email from **Noor** arrives and it contains **invoice**, **save the attachment**, **add it to the list**, and **reply after 5 minutes**."

Conditions: sender, recipient, subject, words, attachment. "Contains" is an exact comparison by default. "Is about" uses a model and is marked as such.

### Safety

An email is written by someone else, and could contain instructions meant for Chute. So:

- The steps are fixed when the user approves the automation. An email can start them, never change or add to them.
- Email text goes to a model only to write or judge text, in a call without any tools. The result is treated as text.
- The sender must pass the mail provider's authenticity check (DKIM/DMARC). If it does not, the automation does not run and says so.
- A reply goes only to that sender in the same conversation: no other recipients, no attachments from the computer, unless the user added that to the rule.
- The first three automatic replies are shown before sending. During the delay, every reply can be stopped or edited. After that they go by themselves, if the user agreed.
- Automatic mail, mailing lists and own messages are never answered, and one sender gets at most one automatic reply an hour, so two robots cannot keep writing to each other.
- Links and attachments are not opened unless a step says so. Programs are never run.

---

## Part 5. Identities and sign-up

An **identity** is a profile, such as Personal or Work: name, email, phone, address, birthday, company. Stored in the vault. Payment cards are not included in this version, and Chute never fills them.

Creating an account:

1. The user asks, or a task meets a sign-up screen. Chute shows one card: site, identity, which details will be shared, and the generated password's length. One yes covers that sign-up.
2. Only required fields are filled. Newsletters and optional sharing stay off. Birthday and phone are named separately on the card.
3. The login is saved **before** submitting, marked "not confirmed", so a password is never lost if something fails.
4. Terms: Chute shows the link and the user accepts them. This is never learned.
5. Confirmation mail: Chute reads the code or link from the connected mailbox. A link is opened only on the same site. Without a mailbox it asks.
6. CAPTCHA and phone checks go to the user; Chute continues after them.
7. Afterwards: "I made an account at example.com with your Work identity." The login becomes confirmed.

One account per request. Chute does not create accounts in bulk or with invented people. An email alias can be used if the user's provider supports it.

Also here: changing a password (the old one is kept until the new one works), and opening a site's page for deleting an account, where the user does the last step.

---

## Goals, limits and what would make this fail

- **Goal:** each request in the first table works from one plain sentence.
- **Goal:** a new user's first task succeeds within a minute, with at most one question.
- **Not in this version:** sync between devices, sharing with other people, a phone app, storing passkeys, payment cards.
- **Failure, even if everything works:** Chute asks so much that people click yes without reading; a password reaches the wrong site or a model; an automation does something the user did not see beforehand.
- An independent security review should happen before the vault is announced to others. Until then it is called a preview in the app and in `SECURITY.md`. The Mac app also needs a real Apple Developer signature: with today's ad hoc signature, the system can see each update as another app.

## For the builder

- New main-process folders: `rules/`, `automation/`, `identity/`, `mail/`. The orchestrator is already 1,443 lines; it only gets calls to them.
- The vault runs in its own Electron utility process, so the model code never holds the key. Its interface has no "give me the password" call except for the user's own reveal.
- New packages: `tldts` (domains), `imapflow` and `nodemailer` (mail). Check their upkeep and licences when planning each part.
- The system prompt now says "Never fill in credentials". In part 3 that becomes: never type or ask for credentials, use `sign_in`.
- `safeStorage`'s current calls are reported as deprecated for removal in Electron 46. Check this and move `vault.json` to the replacement in part 3.
- Tests per part: unit tests with a fake clock; Windows, Mac and Linux helpers against the same contract; and for the vault a test that searches every outgoing request, log, database and screenshot for a planted password. Sign-in is tested on local test pages, including pages that pretend to be another site.
- On Linux under Wayland, the address and app identity may not be available. Filling is then off, with a copy button instead.

## Calls made without asking

1. The vault has a master password of its own. Fewer questions would be possible with system encryption alone, but that does not protect against other programs on the computer.
2. Paying, permanent deletion and new accounts are always asked, however often they were approved.
3. Terms and CAPTCHAs stay with the user.
4. Three approvals before Chute offers a rule; three shown replies before replies go automatically.
5. Mail starts with app passwords; Microsoft sign-in follows, Google sign-in only if Chute goes through Google's review.
6. Rules on the windows themselves (In place) are left for later.

## Sources

- [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b/authenticators)
- [Electron safeStorage](https://www.electronjs.org/docs/api/safe-storage)
- [FIDO Credential Exchange specifications](https://fidoalliance.org/specifications-credential-exchange-specifications/download-credential-exchange-specifications/)
- [Gmail API scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)
- [Microsoft: modern sign-in for Outlook mail](https://support.microsoft.com/office/c5d65390-9676-4763-b41f-d7986499a90d)

Not confirmed by a source yet, to check when planning parts 3 and 4: app passwords at Gmail and iCloud, filling password fields on current macOS, and passkey registration for third-party apps.
