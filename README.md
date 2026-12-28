<h1 align="center">
  <img src="docs/assets/hero.png" alt="Chute. Tell your computer what to do." width="100%" />
</h1>

<p align="center">
  Chute is an open-source assistant that uses your computer for you.<br />
  Inspired by OpenAI’s Skydive, for Windows, macOS and Linux, with the AI model you choose.
</p>

<p align="center">
  <a href="https://chute.omnisyncfi.nl">Website</a> &nbsp;&nbsp;
  <a href="#download">Download</a> &nbsp;&nbsp;
  <a href="#models">Models</a> &nbsp;&nbsp;
  <a href="docs/guide.md">Guide</a> &nbsp;&nbsp;
  <a href="#build-it-yourself">Build it yourself</a> &nbsp;&nbsp;
  <a href="SECURITY.md">Security</a>
</p>

> [!WARNING]
> **This is an early alpha (`v0.8.x-alpha`) that can move your mouse and type for you.** It starts in preview, so nothing happens until you allow it. Stay with it, leave it at **Sensible** or **Safe**, and press **`Esc`** (or **`Ctrl/Cmd+Shift+Esc`**) to stop everything. You use it at your own risk: the authors are not liable for unintended actions or lost data.

## What it does

Type or say what you want. Chute looks at the screen, clicks and types in your own apps, and looks again until it is done.

<img src="docs/assets/result.png" alt="The bar after a task: the answer, what Chute changed, and buttons to undo it or save it as a shortcut" width="100%" />

- **It starts before it’s done talking.** The first click happens as soon as the model has written it, not when the whole answer is in.
- **It knows a button is a button.** It reads the names of the controls on screen as well as the picture, also in browsers and on very wide or very sharp screens.
- **It checks its own work.** When a task seems done, a second model looks at the screen. If you are not there yet, it says what to do next. Up to 12 steps, or as many as you set. When a click changes nothing, it tries another way.
- **Change your mind halfway.** Click **Add a note** while it works. Enter uses it at the next step, **Change now** at once.
- **It writes things down.** Ask it to read a page and save a summary: `.md`, `.txt` and `.json` files go to `~/Documents/Chute/`.
- **It stays out of the way.** One bar at the top of the screen, or wherever you drag it. It rolls up into an orb, in eight styles, and comes back when it has a question. You choose its size, and how much it shows while it works.

You choose what it looks at, in the settings or with **`Ctrl/Cmd+Shift+M`**:

| It looks at | Good for |
|---|---|
| **The controls and a picture of the screen** (`Hybrid`, the default) | Most tasks |
| **Only a picture of the screen** (`Live Stream`) | Games, drawings and apps that hide their controls, or working by voice |
| **Only the names of controls** (`Fast-Path`) | Speed. No picture leaves your computer, and it suits small local models |

### Later, again, or when something happens

<img src="docs/assets/later.png" alt="Chute shows an automation as a sentence you can change, before it starts" width="100%" />

- **Say it in a sentence.** “Remind me to call Tom in an hour”, “ask me how I feel every day at 20:00”, “shut down my computer when nothing has happened for 30 minutes”, “when a file arrives in Downloads, rename it”. Timers and reminders start at once and need no model.
- **You see it first.** Anything that clicks, types, opens or switches off is shown as a sentence you can change, and starts after one yes. Paying and deleting for good are asked every time.
- **You go first.** Automations wait until you have not touched the computer for 20 seconds, and never interrupt a task of yours. Type or say something else while one is working and it stops for you. Shutting down counts down for a minute; any key or movement stops it.
- Chute has to be running for this. New email cannot start an automation yet.

## How it listens

Talk to it, and talk over it. It stops when you do.

<img src="docs/assets/caption.png" alt="Chute’s cursor on the screen, and its answer in a caption at the bottom" width="100%" />

- **You see your words while you’re still saying them.** Answers appear as captions on screen, and Chute’s own cursor shows what it is doing.
- **Hands-free, if you like.** Have a conversation without touching anything, and interrupt whenever you want.
- **Filters for the microphone.** From nothing at all to a noisy room, a soft voice, or only what is close by. Make your own with sliders, and hear the difference first. Each microphone remembers its own.
- **Knows who is talking.** Let Chute learn your voice in half a minute, and it follows only you, also with a television on. It gets better at it while you talk, and can take your voice out of a television that is just as loud. Others in the house get their own memories, language and voice; your logins and permissions stay yours. Off until you turn it on, and all of it on your own computer.
- **Ten kinds of voices.** Edge Neural v2, Groq Orpheus, Gemini TTS, ElevenLabs Flash v2.5, Cartesia Sonic 2, Deepgram Aura 2, OpenAI `gpt-4o-mini-tts`, and three that never leave your computer: Kokoro-82M, Piper and the voices of your system. It starts speaking after the first sentence.
- **Speech recognition** with Web Speech, Groq, OpenAI or a local Whisper.

## Who decides

You do.

<img src="docs/assets/asks.png" alt="Chute asks before it sends a message, and the text can be changed" width="100%" />

- **It asks first.** Unless you give it more freedom, sending, publishing, paying and deleting need your yes, and you can change the text before it goes out.
- **It starts out only pretending.** Until you click **Preview only** in the bar, Chute shows what it would do and does nothing.
- **It can take things back.** Undo one change or the whole task, where that is possible.
- **It refuses some things.** Commands that wipe files and shortcuts that log you out are blocked unless you choose **Permissive** or **God mode**, and it does not look at password managers and banks until you change that.
- **Your keys stay yours.** They are encrypted on your computer, with Windows DPAPI, the macOS Keychain or the Linux Secret Service.

You choose how free it is, in the settings under **Safety**:

| Level | What Chute does |
|---|---|
| **Safe** | Stays out of everything you did not allow, and never pays |
| **Sensible** (the default) | Asks once about new folders and devices, and every time before it sends, pays, deletes or runs a command in a terminal |
| **On a leash** | Looks around freely, and asks before every change |
| **Permissive** | Goes ahead, and only asks before paying, deleting for good, shutting down, and what the levels above block |
| **God mode** | Asks nothing. It ends after an hour or when the computer locks, unless you choose otherwise, and never survives a restart |

Make exceptions for folders, files, features, devices, apps and websites under **Permissions**, such as a folder it never touches. Your own “never” counts at every level, also in God mode. Only you can give Chute more freedom, in the settings: a model or a web page cannot. This is not a wall in the system, because a command in a terminal can reach any folder.

The settings are sentences. Click the underlined words to change them, or type what you are looking for in the bar.

<img src="docs/assets/settings.png" alt="The settings of Chute, written as sentences with underlined words you can change" width="100%" />

### Accounts (preview)

- **A vault for your logins, codes and notes.** Type `passwords` in the bar. One master password, a recovery code for on paper, AES-256-GCM on your own computer. No model sees any of it, and nothing is sent to us.
- **Bring your logins in, or take them along.** Chrome, Edge, Brave, Firefox, Apple Passwords, 1Password, Bitwarden, LastPass, Dashlane, Proton Pass, KeePass (XML) and the FIDO exchange format. Chute shows what is new or different before anything changes.
- **It looks after them.** Strong new passwords, one-time codes, old passwords kept, weak and reused ones listed, and a leak check that sends five characters of a fingerprint and only when you ask.
- **It makes accounts for you.** Keep identities such as Personal and Work in the vault, open a sign-up page and say “make an account for me”. Chute shows what the site gets, makes a strong password, fills in the form, and confirms with the code or link from your mailbox, or a code from Messages on a Mac.
- **It signs in for you.** On websites in Chrome, Edge, Firefox, Brave, Opera and Vivaldi, and in signed apps. It asks the first time; choose *Always here* to skip that. The model can only say “sign in here”, never which password or where.
- **What stays with you.** Robot checks, passkeys, administrator prompts, payment details and drop-down lists. Chute never fills in a password on a page that is not secure or belongs to another site.
- On Linux it needs X11. It has not been tried on a Mac yet. The vault has not been checked by an outside expert, so keep your logins in another place too.

[SECURITY.md](SECURITY.md) has the details.

## What it learns

- **Explain it once.** Save a finished task under a name. Next time, saying the name is enough.
- **It remembers what worked.** When a task worked, Chute keeps the steps, and the next time it goes without the detours. You can turn this off in the settings.
- **Give it an app it has never seen.** Open **Skills**, then **Learn an app**: Chute looks at the app and writes a skill for it. Logic Pro, Final Cut Pro, browsers with simple games, web pages with dashboards, and reading and saving pages are already in there.
- **Share what it learned.** Skills are JSON files you can export and import. The [Skill Hub](https://skills.chute.omnisyncfi.nl/api/skills) has those of other people, one click away, and you can add yours.
- **It remembers what you tell it.** Preferences, facts, notes about apps and ways of working. Read and remove them under **What Chute knows**.
- **You can look back.** **What Chute did** has every task in plain words, with **Run again**, **Edit first** and **Delete**.
- **It works with other programs.** Connect MCP servers to Chute, or control Chute over MCP, under **Connected tools**.

## Download

There are three ways to get Chute. The code is the same for everyone, and stays open.

<p><a href="https://chute.omnisyncfi.nl/get"><img src="docs/assets/get.svg" alt="Get Chute ready to install, for $1.99" height="56" /></a></p>

| | What you get | What it takes |
|---|---|---|
| **Build it yourself** | The newest Chute, for Windows, macOS and Linux | Free. A few tools and a terminal: [how to build it](docs/building.md) |
| **[Get it ready to install](https://chute.omnisyncfi.nl/get)** | The newest Chute, for Windows, macOS and Linux | $1.99 once, less than a cup of tea. Nothing to build |
| **Take 0.7.0** | An older Chute for Windows and Linux, ready to install | Free, on the [releases page](https://github.com/RJ-14/chute/releases). It keeps working, but gets no more updates and does not have the new voice features |

**Why ask for anything?** I am not trying to get rich from this. Chute took a lot of work, and it needs hardware, subscriptions and more to keep going, like my other projects. The $1.99 covers a little of that. If you would rather not, or cannot, build it yourself with my blessing: it is the same Chute.

**Good to know**

- **Windows** 10 or 11, on 64-bit Intel and AMD. Windows may warn about an unknown publisher, because Chute has no paid certificate.
- **macOS** 13 or later. Allow **Accessibility** and **Screen Recording** in System Settings.
- **Linux** needs X11 with `xdotool`, or Wayland with `ydotool`. `python3-gi` and `gir1.2-atspi-2.0` let it read the controls. Restart a browser that was already open once.

## Before you jump

**Pick a paid model for real work.** Chute comes with free models so anyone can try it for $0, but they keep it waiting. A task sends picture after picture, so you soon run into limits (`HTTP 429`), waits of 5 to 20 seconds or more for each step, and changes of model halfway that lose the thread. A paid key, an OpenCode Go subscription or a model on a strong computer of your own feels very different.

| Key | What it does |
|---|---|
| `Ctrl/Cmd + Shift + Space` | Open Chute |
| `Ctrl/Cmd + Shift + M` | Change what it looks at |
| `Esc` or `Ctrl/Cmd + Shift + Esc` | Stop everything: thinking, clicking and talking |

## Models

| Provider | Models to pick | How it is | What it costs you |
|---|---|---|---|
| **Anthropic** (paid) | `claude-sonnet-4`, `claude-opus-4` | Best overall for apps, browsers and longer tasks | Paid per token, with the fewest wasted steps and wrong clicks |
| **OpenAI** (paid) | `gpt-4.1`, `gpt-4o` | The quickest, and precise | Paid per token |
| **OpenCode Go** (subscription) | `deepseek-v4.1-flash`, `claude-haiku-5-5`, `gpt-6-luna`, `kimi-k3.1-pro` | Best value: more than 30 models in one subscription | Far more reliable than the free ones |
| **Google Gemini** (paid) | `gemini-2.5-pro`, `gemini-3-flash-preview` | Sees well and remembers a lot | Cheap and fast when paid; the free tier is slowed down a lot |
| **Ollama** (on your computer) | `qwen2.5vl:7b` with a picture, `qwen2.5:14b` for controls only | Free, private and without limits | Needs Apple silicon with 16 GB or more, or a graphics card; slow without |
| **Free tiers** (Gemini, Groq, OpenRouter `:free`, GitHub Models) | Chosen for you | Fine for a first look and tasks of one step | Limits, long waits, and few pictures |

- **When one model fails, the next takes over.** You set the order under **Thinking and voice**. Without a key of your own it is Gemini, Groq, GitHub Models, OpenRouter `:free`, Ollama, and then Chute’s own simple rules.
- **Choose from the live list of each provider**, press **Test** to see how fast it answers and whether it is healthy or cooling down, and **Use this model first** to put it on top. **Get Key** opens the right page of the provider.
- **OpenCode Go and Zen** work with all their kinds of models (`chat-completions`, Anthropic `messages` and OpenAI `responses`), and a task stays in one session (`x-opencode-session`).

## Build it yourself

You need **Node.js** 24 or 26, **pnpm** 10 or later (`corepack enable`) and **Git**.

```bash
git clone https://github.com/RJ-14/chute.git
cd chute
pnpm install
pnpm dev
```

To let Chute click and type while you develop:

- **Windows** needs nothing else.
- **macOS** needs the Xcode Command Line Tools (`xcode-select --install`). Allow **Accessibility** and **Screen Recording** for your terminal in *System Settings → Privacy & Security*.
- **Linux** needs one of these:

  ```bash
  # X11
  sudo apt install xdotool xclip x11-utils libgtk-3-bin python3-gi gir1.2-atspi-2.0
  # Wayland
  sudo apt install ydotool wl-clipboard libgtk-3-bin python3-gi gir1.2-atspi-2.0
  ```

If your package manager skipped unpacking Electron, `pnpm dev` repairs it the first time.

To make an app you can install, follow [Building Chute](docs/building.md).

**Models and voices on your own computer.** Install [Ollama](https://ollama.com/download), start it with `ollama serve`, and download a model such as `qwen2.5vl:3b` or `qwen2.5:7b` under **Thinking and voice**. For a voice, run a server such as [Kokoro-FastAPI](https://github.com/remsky/Kokoro-FastAPI) on `http://localhost:8880/v1` and choose Kokoro in the same place.

<details>
<summary><b>All scripts</b></summary>

| Command | What it does |
|---|---|
| `pnpm dev` | Start the app while you work on it |
| `pnpm typecheck` | Check the types everywhere |
| `pnpm test` | Run all tests except the live ones |
| `pnpm test:functional` | Only the functional tests, in six levels of difficulty |
| `CHUTE_LIVE=1 pnpm test:live` | Operate a real window and then the packaged app. Takes over your mouse and keyboard; run `pnpm package:dir` first |
| `pnpm build` | Build the app without packaging it |
| `pnpm package:win`, `:mac`, `:linux` | Make the installers |
| `pnpm package:dir` | Make the app as a folder in `release/`, for a quick try |

</details>

Every feature, screen and setting is explained in [the guide](docs/guide.md). How it is put together is in [docs/architecture.md](docs/architecture.md). Want to help? Start with [CONTRIBUTING.md](CONTRIBUTING.md).

## By the same maker

[**OmniSyncFi**](https://omnisyncfi.nl/?utm_source=chute_github&utm_medium=referral&utm_campaign=crosspromo): every floor, one beat. Play your PC, Mac, turntable, TV or FLAC files through every speaker in the house, perfectly in time, from your desk or iPhone. With LR4 crossovers, EQ and calibration by microphone. Made in the Netherlands.

The code of Chute has the [MIT License](LICENSE). The ready-made apps you pay for have [their own terms](LICENSE-READY-MADE.md): please do not share them.
