# Security Policy

## Experimental Status

**Chute is highly experimental computer-use software.** When Live Control mode is enabled, AI models can move your mouse, click UI elements, focus windows, open URLs, and type keyboard input on your desktop. **Use strictly at your own risk.**

## Built-In Safety Measures

- **Dry-Run by Default**: Chute starts in `DRY-RUN` mode so actions are only simulated on the transparent overlay until you explicitly switch to `LIVE`.
- **Instant Panic Stop**: Press `Esc` (or `Ctrl/Cmd+Shift+Esc` globally) to immediately abort in-flight AI streams, OS actions, and speech playback.
- **Levels and Permissions**: One level (Safe, Sensible, On a leash, Permissive) sets how free Chute is; rules for folders, files, features, devices, apps and websites make exceptions. See below.
- **Destructive Commands**: Patterns such as `rm -rf`, `format`, `shutdown` and `Alt+F4` are blocked, and asked about at Permissive.
- **Encrypted Key Storage**: API keys are stored via Electron `safeStorage` (Windows DPAPI / macOS Keychain / Linux Secret Service) and never exposed to the renderer process.
- **Vault for Logins (preview)**: Kept in a separate process and encrypted with AES-256-GCM under a master password (scrypt, N=2^17). No model, log, history or MCP client gets a password from it. See below.
- **Sandboxed Renderer**: All BrowserWindows run with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.

## Permissions

- Code decides, in one place, before every action: for tasks, automations, and programs that control Chute. A model is told what was refused and has no say.
- Only the settings window raises the level or loosens a rule. A typed or spoken sentence, a model, a web page or another program can only make Chute more careful.
- Paths are judged where they really lead, after links, `..` and other spellings. A share of this computer counts as the folder it is; one that Chute does not know is refused.
- A command is shown whole before it runs, also when it was typed in pieces or is pasted. What already stood on the command line before Chute came is not in the question.
- A page that Chute reads by itself cannot send it on to this computer or to a device on the network.
- **It is not a wall in the system.** What Chute opens, saves or gives to a tool itself is certain. In other apps it depends on what the window shows. A command in a terminal can reach any folder, and what a connected tool does by itself cannot be seen, so both have a permission of their own. Who needs a wall needs another user account.
- **God mode** asks nothing. A web page or mail that tries to give Chute orders is then not stopped by a question. It is turned on by hand, ends after an hour or when the computer locks unless chosen otherwise, never survives a restart, and never counts for automations and other programs. The user's own "never" rules hold.

## Devices on the Network

- Off until it is turned on, and asked for each network. A network is recognized by the hardware address of its router; until that is known, and in every network without a yes, nobody is contacted. Only private addresses of the network the computer is in are contacted.
- It listens to what devices announce. Trying ports happens only when the user starts it. Nothing signs in, tries passwords or looks for weak spots.
- What devices say is untrusted text: shortened, cleaned, and marked as data for a model. The list stays on the computer.
- Rules about devices also count while looking around is off.

## The Vault Is a Preview

It has not been reviewed by an independent security expert. Keep your logins in another place too.

It protects against someone who gets the file, another account on the computer, and a model or web page that asks for a password. It does **not** protect against a program that already runs under your own account while the vault is open: such a program can read the screen, the keyboard, the clipboard and the memory of other programs. JavaScript cannot guarantee that a password is wiped from memory after locking.

### Signing In

- Where a login may be used is decided by code, from the signature of the program and the address the browser itself reports: https only, the same registered domain, and the same frame. Text on a page or an answer of a model has no say. The vault process checks this again itself.
- Passwords are typed by a helper of the vault process, without the clipboard, into a field that hides its text. The program, page and field are checked before the first character, the window and the field before every next one.
- What was filled in is taken out of everything for models, voices, records and screenshots until the vault locks. A page that shows a password in another form, such as reversed or as a picture in part of the window Chute did not read, can still get past that.
- The first sign-in on a site or in an app is always asked. A password goes to the same site once in a task, however often the model tries, so a wrong one locks no account. Other programs (MCP) cannot sign in, and automations only where you chose *Always here*.
- Passwords typed in a browser are then in that browser: an extension or the site itself can read them.

### Making Accounts

- One account for each request, always asked, never by an automation or another program. The card shows every detail the site gets; a later page that wants more asks again. A page of another site gets nothing.
- Details, passwords and codes go from the vault process to the page. Models see that an account was made, not for whom. What a page itself shows afterwards, such as your name, a model can see like anything else on the screen.
- Only a box about the terms or privacy is ticked for you, as the card says. A box that is about more than that is yours.
- An account counts as confirmed when a code or link was accepted, or the page shows that you are signed in. Otherwise Chute says that it cannot tell, and the login stays marked as not confirmed.
- Chute does not solve or get around checks for robots. It gives them to the user.
- The mailbox is read only while a sign-up waits for its confirmation, over TLS, without marking anything as read. Only mail from the site, or that names it, is opened. It can give a code, and only the site's own mail can give a link, to the very same site. An app password gives access to the whole mailbox, so it is kept in the vault like any other password.
- On a Mac, reading a code from Messages needs Full Disk Access, which is a broad permission. Without it you type the code yourself.

## Reporting a Vulnerability

Please report security issues via GitHub Security Advisories on the `RJ-14/chute` repository rather than opening a public issue.
