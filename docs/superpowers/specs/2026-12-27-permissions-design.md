# Permissions: what Chute may use, and how freely

Date: 2026-12-27. Status: waiting for approval. Goes with [finding devices on the network](2026-12-27-network-discovery-design.md), which is built after this.

## Why

Chute has rules for apps and websites, but none for folders, files, features or devices. People want to leave it working without wondering what it touches. One choice should set how free it is; single rules make exceptions.

## Five levels

| | Safe | Sensible | On a leash | Permissive | God mode |
|---|---|---|---|---|---|
| Folder, file or device without a rule | stays out | asks once | goes ahead | goes ahead | goes ahead |
| App or website without a rule | asks once | goes ahead | goes ahead | goes ahead | goes ahead |
| Changing files | asks each time | asks once per folder | asks each time | goes ahead | goes ahead |
| Connected tool without a rule | never | asks once per tool | asks each time | goes ahead | goes ahead |
| Terminal, printing | never | asks each time | asks each time | goes ahead | goes ahead |
| Sending, posting, deleting | asks each time | asks each time | asks each time | goes ahead | goes ahead |
| Deleting for good, shutting down | never | asks each time | asks each time | asks each time | goes ahead |
| Paying | never | asks each time | asks each time | asks each time | goes ahead |
| Commands that wipe disks or files | never | never | never | asks each time | goes ahead |

- "Asks once" offers: only for this task, always, never. "Always" and "never" become a rule.
- **Sensible is the start** for everybody. Who had turned off "asks first" before sending gets Permissive, and is told once.
- "Preview only" stays a separate switch and works at every level.

## God mode

- Turned on by hand in the settings only, after a page that says what it means: a web page or mail can try to give Chute orders, and nothing will ask before it pays, sends or deletes.
- It ends after an hour, when the computer locks, and when Chute stops. Then the earlier level is back. "Until I turn it off" can be chosen, except that a restart always ends it.
- The bar and the orb show it all the time.
- **The user's own "never" rules still hold.** They were made on purpose, and a rule can be removed in one click. The built-in list of banks and password managers does not hold.
- Automations and other programs that control Chute keep the earlier level.

These are not restrictions but how Chute works, so they stay: a model never gets a password from the vault, a password goes only to the site it belongs to, CAPTCHAs and phone codes go to the user, and Esc stops everything.

## Rules

They read as sentences, like the app rules: "It may only open files in Downloads." "It never touches Taxes." "It asks before printing."

- **Folders and files:** never; only open; open and change. Added with the system's own folder window or by dropping a folder. Chute's own folder in Documents starts as "open and change".
- **Features:** terminal, clipboard, reading web pages by itself, opening websites, automations, shutting down, signing in, making accounts, remembering and learning, and each connected tool.
- **Devices:** microphone, camera, printers, USB drives, network drives, phone, and every device found on the network.
- The most precise rule wins: file, folder, drive, everything. In a tie the strictest one. A rule always wins from the level, except as said under God mode.
- A sentence typed or spoken, a model, a web page or another program can only make rules stricter or the level lower.

## How it is enforced

One place decides, before every action, for Chute's own tasks, automations and programs that control it. The model is told the outcome and never decides it.

| Way to a file or device | How sure |
|---|---|
| Chute opens or saves a document | certain; checked on the real path, after links and ".." are followed |
| A connected tool is given a path or address | certain for what Chute sends; what the tool does by itself cannot be seen, and the settings say so |
| Clicking and typing in the file manager, or in a window to open or save | from the folder the window shows |
| Other apps | only when the title or window shows the file. Otherwise Safe and Sensible ask once per app and task, and the other levels go ahead |
| Typing in a terminal | under the terminal rule only: a command can reach any folder |
| Microphone and camera | certain for Chute itself. Chute's own window is refused the camera from now on; today it would get it. For other apps, a button that starts the camera or a call is asked about when it can be recognized |
| Printing | when the print window or its button is recognized |

A "never" on a folder is therefore a strong habit of Chute, not a wall in the system. Who needs a wall needs another user account; the settings say this in one sentence.

## Approaches

- **Rules for everything in the present rule book, with a level for what has no rule (chosen).** One way of deciding, one kind of sentence.
- **Only a level.** Simple, but no exception for one folder.
- **Run Chute under a limited system account.** A real wall, but clicking in the user's own apps stops working.

## Settings that change

"Asks first" and "blocks dangerous commands" disappear into the level. App rules, what was learned from approvals, and the hidden list stay as they are. Under Safety: "Chute works at *Sensible*" with the five levels, each in one line; below it the rules by folder, feature, device, app and website, with "Add a rule".

## Tests

- The whole table, every cell, and every order of precise and general rules.
- Paths: links, short Windows names, "..", capitals, network paths, a removed drive.
- Nothing but the user's hand raises the level: sentence, voice, model, web page, automation, other program.
- God mode ends in all four ways, and never reaches automations or other programs.
- Settings of 0.6.0 and 0.7.0 are carried over.
- In the packaged app on Windows: file manager and save window. On a Mac: by the user.

## My calls, to check

What each level means, Sensible as the start, the hour for God mode, that "never" rules hold in it, and that nothing but the user's hand can raise a level.

## Not in this version

Rules by time of day, rules for one person among several users, and a wall in the operating system.
