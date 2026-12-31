# The Chute guide

Everything Chute can do, every screen, and what changes when you change a setting. For people who use Chute, and for whoever works on it next.

- [The bigger picture](#the-bigger-picture)
- [Every screen](#every-screen)
- [Every feature](#every-feature)
- [Every setting, and what it changes](#every-setting-and-what-it-changes)
- [How free Chute is](#how-free-chute-is)
- [Listening in a noisy place](#listening-in-a-noisy-place)
- [Lists to look things up in](#lists-to-look-things-up-in)
- [What Chute cannot do](#what-chute-cannot-do)
- [Versions](#versions)
- [Keeping this guide right](#keeping-this-guide-right)

## The bigger picture

### What happens when you ask for something

1. **You say or type it.** If it is a setting ("captions off") or a reminder ("remind me in an hour"), Chute does it at once, without a model. Everything else is a task.
2. **It looks.** At the names of the controls in the window in front, at a picture of the screen, or both.
3. **It thinks.** The first model in your list gets the task, what is on the screen, the skills for this app and what Chute remembers. If that model fails, the next one takes over.
4. **It checks whether it may.** Before every action, code compares it with your level and your rules. A model has no say in this.
5. **It acts,** while the model is still writing the rest. Then it waits until the screen has come to rest.
6. **It looks again,** and repeats this until it is done, or has used the most steps you allow.
7. **It checks the result,** with a second look at the screen if needed.
8. **It tells you** what it changed, what you can undo, and what it learned for next time.

### Five choices that matter more than all the others

| Choice | Where | What it changes |
|---|---|---|
| **The model** | Thinking and voice > Which model thinks | Nearly everything you notice: speed, wrong clicks, and how long a task can be. Free ones are fine for a first look, but keep you waiting. |
| **Preview or real** | First sentence of the settings, or *Preview only* in the bar | In preview Chute only shows what it would do. Nothing on your computer changes. |
| **The level** | Settings > Safety | How often you are asked, and what Chute stays out of. More freedom means fewer questions, and nobody who stops a mistake or a trick on a web page. |
| **What it looks at** | Settings > How it works, or `Ctrl/Cmd+Shift+M` | Speed, accuracy, and whether a picture of your screen goes to the model. |
| **Whom it listens to** | People > Recognizing voices | Off: whoever is loud enough. On: only the voices you choose, also with a television on. |

### What leaves your computer

| | Goes to | Unless |
|---|---|---|
| Your task, the names of controls, a picture of the screen | The model you chose | You use a model on your own computer (Ollama), or *only the names of controls* for no picture |
| What you say | The speech engine you chose | You let a model on this computer listen (Moonshine or Parakeet), or a Whisper server of your own. Speech that is clearly from somebody Chute does not listen to goes nowhere |
| Answers read aloud | The voice service you chose | You use Kokoro, Piper or the voices of your system |
| Anonymous counts: version, system, and how tasks ended | Matomo and Google Analytics | You turn off usage statistics |
| Logins, voice profiles, the list of devices | Nobody | |

## Every screen

### The bar

One line at the top of the screen, or wherever you drag it. It stays above other windows.

| Part | What it is for |
|---|---|
| **The orb** | Shows what Chute is doing. Click it to shrink the bar to only the orb, and again to get the bar back |
| **What should I do?** | Type a task, a setting or the name of a shortcut. A line below it says what Enter will do. `Shift+Enter` always starts a task |
| **Preview only** | Chute only pretends. Click it to let Chute click and type |
| **God mode** | Only there while it is on. Click it to turn it off |
| **As (name)** | You type for somebody else. Click it to be the owner again |
| **Update** | A new version is ready. Click it to restart into it |
| **The microphone** | Talk. Right-click it for *How Chute hears you*. It shows a crossed-out person when it heard somebody it does not listen to |
| **The menu** | Everything Chute can do and may do |
| **The dots** | Drag the bar. In the lower half of the screen, panels open upwards |

**While it works** the line shows the current step. Click it for all steps. **Add a note** steers: Enter uses it at the next step, **Change now** at once. **Stop** or `Esc` ends everything.

### The cards below the bar

| Card | When | What you can do |
|---|---|---|
| **Result** | A task is over | Read the answer, undo one change (the underlined words) or all, show the steps, save it as a shortcut, or *Do it for real* after a preview |
| **Question** | Chute needs to know something | Click an answer, press `1` to `4`, or type your own |
| **Approval** | Something is about to be sent, published, paid or deleted | Change the text first, say yes or no. Needs a click; a stray key does nothing |
| **Permission** | A new folder, device, tool or app | *Only this task*, *Always* or *Never* |
| **Automation** | You asked for something later that acts | Change the sentence, then start it or not |
| **Reminder, question, countdown** | An automation has something to say | *In 10 minutes*, *Done*, answer, *Wait*, *Skip* or *Stop* |
| **Was that you?** | Chute is not sure whose voice it heard | *That was me* or *Not me*. Without an answer in 8 seconds it does nothing |
| **Signing in, making an account** | A page wants a login or your details | See what the site gets, and say yes, *Always here* or no |
| **Tour, and small questions** | The first time, or when something is missing | Try an example, choose a model, give access, start with the computer. *Not now* is never asked again |

### On the rest of the screen

Chute's own **cursor** with a word about what it does, a soft **glow** at the edges while it works, **boxes** around things it points out, **captions** with your words and its answers when only the orb is there, and a large **countdown** before the computer switches off.

### The orb

The bar rolled up into a small character in the corner. It comes back as a bar when it has a question. Eight styles: Chute Pilot, Freefall Chute, Para-Wing Glider, Astro Buddy, Plasma Core, Retro Pixel Bot, Cyber Neko and Liquid Aurora.

### The menu: settings as sentences

The settings read like text. Underlined words can be changed. Type in the bar to find any setting. Under the sentences are ten doors:

| Door | What is behind it |
|---|---|
| **What Chute did** | Your shortcuts and every earlier task: *Run again*, *Edit first*, *Delete*, and each step exactly as it was done |
| **Automations** | What is planned, when it is next, what happened before. *Run now*, *Pause*, *Remove* |
| **People** | Everybody who talks to Chute: name, language, voice, what it remembers about them. Also *Recognizing voices* |
| **Accounts** | The vault: logins, notes, identities, mailboxes, what needs attention, moving logins in and out |
| **Skills** | What Chute knows about apps. Turn them on or off, find more, or let it learn one |
| **What Chute knows** | Memories, tasks it learned, your answers to its questions. Forget any of it, or add something |
| **Connected tools** | Other programs Chute can use (MCP), and letting other programs use Chute |
| **My network** | Devices on your own network, what they offer, and whether Chute may use them |
| **Thinking and voice** | The order of models, keys, models on this computer, the microphone filter, the voice |
| **Extensions** | Only there when your copy of Chute has an extension: turn it on, open its own page, and see, disconnect and remove the devices you added |
| **This computer** | Updates, starting up, a check whether everything works, speed and tokens, what Chute sees, the tour |

**The parachute** on the left of these pages is a height: pull it up for the overview, down for the details. At the very bottom of the menu is **Quit Chute**.

### The menu next to the clock

*Open Chute*, *Shrink to the orb*, *Move the bar back to the top*, *Preview only* or *Let Chute click and type*, *Check for Updates* and *Quit Chute*.

## Every feature

*Since* is the version it first came in. Later versions often made it better.

### Doing things

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| Uses your computer | Clicks, types, scrolls, drags, holds keys and switches windows in your own apps | 0.1.0 | `src/main/engine/orchestrator.ts` |
| Three ways of looking | Controls and a picture, only a picture, or only the names of controls | 0.1.0 | `src/shared/modes.ts` |
| Checks its own work | A second look at the screen before it says it is done | 0.1.0 | `src/main/engine/orchestrator.ts` |
| Preview | Shows what it would do, and does nothing | 0.1.0 | `src/main/os/dryrun.ts` |
| Stop at once | `Esc` ends thinking, clicking and talking | 0.1.0 | `src/main/index.ts` |
| Change your mind halfway | Add a note while it works, or change direction at once | 0.2.0 | `src/main/engine/orchestrator.ts` |
| Drags and holds keys | For games, drawing and timelines | 0.2.0 | `src/shared/types.ts` |
| Plays 2048 by itself | The model reads the board once; after that Chute works out every move itself and checks it in a picture, about three moves a second. It stops when something lies over the board, another window comes to the front, or you say something | 0.8.0 | `src/main/play/` |
| Writes files | Saves summaries and notes as `.md`, `.txt` or `.json` in `Documents/Chute` | 0.2.0 | `src/main/engine/orchestrator.ts` |
| Asks when it is stuck | A question with answers to click, instead of guessing | 0.2.2 | `src/renderer/components/QuestionCard.tsx` |
| Opens files | Opens a document it found or made | 0.2.10 | `src/main/engine/orchestrator.ts` |
| Reads web pages by itself | Fetches an article without opening a browser | 0.2.13 | `src/main/engine/orchestrator.ts` |
| Very wide and sharp screens | Clicks land where they should on ultrawide and high-resolution screens | 0.5.0 | `src/main/engine/targeting.ts` |
| Notices it is going in circles | Tries another way when a click changes nothing | 0.5.0 | `src/main/engine/orchestrator.ts` |
| Several screens | Looks at the screen with the window you work in | 0.5.2 | `src/main/os/screenGeometry.ts` |
| Pastes long text | Long or special text goes in at once, instead of letter by letter | 0.5.2 | `src/main/os/windows.ts` |
| Starts before it is done talking | The first click happens while the model is still writing the rest | 0.6.0 | `src/main/ai/planStream.ts` |
| Fast helpers for each system | Small native programs click and read the screen on Windows, macOS and Linux | 0.6.0 | `native/` |
| Waits just long enough | Watches until the screen is at rest, instead of counting seconds | 0.6.0 | `src/main/engine/settle.ts` |
| Undo | Take back one change or all of them, where that is possible | 0.6.0 | `src/main/engine/undo.ts` |
| Says what it changed | A sentence with every change, instead of "done" | 0.7.0 | `src/renderer/hud/RunCard.tsx` |

### Later, again, or when something happens

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| Timers and reminders | "Remind me to call Tom in an hour". Works without a model | 0.7.0 | `src/shared/when.ts` |
| Automations from a sentence | "When a file arrives in Downloads, rename it". You see it as a sentence first | 0.7.0 | `src/main/automation/service.ts` |
| Starts when something happens | On time, when you are away, or when an app opens, a file arrives or the battery runs low | 0.7.0 | `src/main/automation/signals.ts` |
| You go first | Waits until you have not touched the computer for 20 seconds, and stops when you type or say something | 0.7.0 | `src/main/automation/runner.ts` |
| Asks you questions | "Ask me how I feel every day at 20:00", and keeps the answers on this computer | 0.7.0 | `src/main/automation/journal.ts` |
| Switches the computer off | Shut down, restart, sleep or lock, with a minute to stop it | 0.7.0 | `src/main/system/power.ts` |

### Listening and talking

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| Talk instead of type | Say what you want | 0.1.0 | `src/renderer/hud/useVoiceInput.ts` |
| Captions | Your words and its answers on the screen | 0.1.0 | `src/renderer/overlay/OverlayApp.tsx` |
| Speaks its answers | With a free voice, or one on your own computer | 0.1.0 | `src/main/ai/tts.ts` |
| Ten kinds of voices | From free to paid, and three that never leave your computer | 0.4.0 | `src/main/ai/tts.ts` |
| Choice of speech engine | Groq, OpenAI, a Whisper server of your own, or a model on this computer | 0.4.0 | `src/main/ai/tts.ts` |
| Listens on this computer | Moonshine for English, or Parakeet for 25 languages. Nothing to pay, no limit, and your voice stays here. One download in the settings | 0.8.0 | `src/main/voice/listening.ts` |
| Tells speech from noise | A door, a fan or typing does not interrupt it or keep it listening | 0.8.0 | `src/renderer/audio/sense.ts` |
| Interrupt it | It stops when you start talking | 0.4.0 | `src/renderer/audio/voicePipeline.ts` |
| Keep the conversation going | Listens again after each answer | 0.4.0 | `src/renderer/hud/useVoiceInput.ts` |
| Words while you say them | You see what it hears before you are done | 0.6.0 | `src/renderer/components/VoiceTranscript.tsx` |
| Knows its own voice | Does not take its own voice from the loudspeaker for yours | 0.7.0 | `src/renderer/audio/ownVoice.ts` |
| Microphone filters | Seven of them, for a noisy room, a soft voice, or only what is close by. Each microphone remembers its own | 0.8.0 | `src/shared/micFilters.ts` |
| Your own microphone filter | Sliders in plain words, and *Hear the difference* before you choose | 0.8.0 | `src/renderer/panels/MicFilterPanel.tsx` |
| Wakes up by its name | Say "Hey Chute" from across the room, and what you want right after it. | 0.8.0 | `src/renderer/audio/wakeWord.ts` |
| Commands by voice | "Chute, stop", "Chute, stop listening", "Chute, execute …". Recognized on your computer from the words, also in Dutch | 0.8.0 | `src/shared/commands.ts` |
| Writes down what is said | "Chute, transcribe" gives a document with times, and names when it knows the voices | 0.8.0 | `src/renderer/audio/follower.ts` |
| Translates what is said | "Chute, translate to Spanish", from any language it hears, as captions and out loud when you want | 0.8.0 | `src/main/ai/translate.ts` |
| The sound of your Mac | Writes down or translates videos and calls, with a volume for the original and one for the translation. Needs macOS 14.2 | 0.8.0 | `src/main/voice/computerSound.ts` |
| Recognizes your voice | Read six sentences, and it follows only you, also with a television on | 0.8.0 | `src/main/voice/engine.ts` |
| Learns your voice while you talk | Gets better at it from longer sentences it is sure about. It keeps no sound of them | 0.8.0 | `src/main/voice/learning.ts` |
| Takes your voice out of others | For people or a television talking through you | 0.8.0 | `src/main/voice/separate.ts` |
| Asks "was that you?" | In doubt it shows the words and waits for you | 0.8.0 | `src/renderer/hud/DoubtCard.tsx` |
| A place for everybody | Others in the house get their own memories, language and voice. Your logins and permissions stay yours | 0.8.0 | `src/main/people/people.ts` |

### Deciding and staying safe

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| Blocks dangerous commands | Commands that wipe files, and shortcuts that log you out | 0.1.0 | `src/main/security/guardrails.ts` |
| Keys encrypted | With the protection of your own system | 0.1.0 | `src/main/security/vault.ts` |
| Asks before it matters | Before it sends, publishes, pays or deletes, and you can change the text | 0.6.0 | `src/main/engine/approvals.ts` |
| Rules for apps and websites | "Never look at Photos", "ask before sending in Mail" | 0.7.0 | `src/main/rules/ruleBook.ts` |
| Learns from your answers | Offers to stop asking about something you always approve | 0.7.0 | `src/main/rules/ruleBook.ts` |
| Stays out of banks and password managers | They are left out of what it reads, and painted black in pictures | 0.7.0 | `src/main/rules/shield.ts` |
| Five levels | From Safe to God mode | 0.7.0 | `src/shared/permissions.ts` |
| Permissions | For each folder, file, feature and device | 0.7.0 | `src/main/permissions/permissions.ts` |
| Others are never freer than Sensible | Whatever level you chose for yourself | 0.8.0 | `src/shared/permissions.ts` |

### Accounts (preview)

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| A vault | Logins, codes and notes behind one master password. No model sees any of it | 0.7.0 | `src/main/identity/vault.ts` |
| Moves logins in and out | From and to 12 other password managers and formats. You see what is new or different first | 0.7.0 | `src/main/identity/exchange/index.ts` |
| Looks after passwords | Makes strong ones, lists weak and reused ones, checks for leaks when you ask | 0.7.0 | `src/main/identity/health.ts` |
| Signs in for you | In browsers and signed apps. The model never sees which password | 0.7.0 | `src/main/identity/signIn.ts` |
| Makes accounts for you | Fills in the form with the identity you choose | 0.7.0 | `src/main/identity/signUp.ts` |
| Confirms accounts | With the code or link from your mailbox, or from Messages on a Mac | 0.7.0 | `src/main/identity/confirm.ts` |

### Learning and remembering

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| History | Every task, to run again or change first | 0.1.0 | `src/main/db/store.ts` |
| Memory | "Remember that I like short answers" | 0.2.0 | `src/main/db/store.ts` |
| Skills | What it knows about an app. Five are built in | 0.2.0 | `src/main/skills/builtins.ts` |
| Learns an app | Looks at the app in front and writes a skill for it | 0.2.0 | `src/main/skills/manager.ts` |
| Skill Hub | Install skills of others, or share yours | 0.2.0 | `src/main/skills/manager.ts` |
| Shortcuts | Give a finished task a name. Next time the name is enough | 0.6.0 | `src/renderer/hud/SaveShortcut.tsx` |
| Learns from what worked | Keeps the steps that mattered, and goes without the detours the next time | 0.7.0 | `src/main/engine/learner.ts` |

### Models

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| The model you choose | Paid, free or on your own computer | 0.1.0 | `src/main/ai/providers.ts` |
| The next one takes over | A list you put in order. When one fails or is too busy, it goes on with the next | 0.1.0 | `src/main/ai/providers.ts` |
| Models on your own computer | Download and use them through Ollama | 0.1.0 | `src/main/ai/localModels.ts` |
| Speed and tokens | How fast each model was, what it used, and what it did in each step | 0.2.2 | `src/renderer/components/NerdStatsPanel.tsx` |
| Live list and test | Models as the service lists them now, with a button to test one | 0.3.0 | `src/renderer/panels/KeysPanel.tsx` |
| OpenCode Go and Zen | One subscription or account for many models | 0.3.0 | `src/main/ai/providers.ts` |

### Other programs and devices

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| Connected tools | Chute uses other programs through MCP | 0.2.4 | `src/main/mcp/mcpClient.ts` |
| Used by other programs | They give Chute tasks through MCP, on this computer only | 0.2.4 | `src/main/mcp/mcpServer.ts` |
| Devices on your network (preview) | Finds printers, storage, media players and more, so you can say "put it on the NAS" | 0.7.0 | `src/main/network/service.ts` |

### How it looks and fits in

| Feature | What it does for you | Since | Code |
|---|---|---|---|
| Windows, macOS and Linux | The same Chute on all three | 0.1.0 | `src/main/os/driver.ts` |
| Updates itself | Checks, downloads, and restarts when you say so | 0.2.1 | `src/main/updater/autoUpdater.ts` |
| Starts with the computer | So shortcuts and automations always work | 0.2.1 | `src/main/system/systemIntegration.ts` |
| Orb styles | Eight characters | 0.2.5 | `src/renderer/components/ChuteOrb.tsx` |
| Bar and orb are one | The bar rolls up into the orb and unrolls again | 0.6.0 | `src/renderer/hud/HudApp.tsx` |
| Check that everything works | Access, microphone and model on one page | 0.6.0 | `src/renderer/hud/SetupCard.tsx` |
| Settings as sentences | Read them, and click the words you want to change | 0.7.0 | `src/renderer/panels/HomePanel.tsx` |
| Settings by typing | "Talk slower", "captions off", in English and Dutch | 0.7.0 | `src/renderer/intent.ts` |
| The parachute | Go from everything to one detail and back | 0.7.0 | `src/renderer/panels/Descent.tsx` |
| Four sizes, any place | Small to very large, and drag the bar anywhere | 0.7.0 | `src/main/hudWindow.ts` |
| Tour | Three steps, and the first is a real task | 0.7.0 | `src/renderer/hud/Tour.tsx` |

## Every setting, and what it changes

The first column is the name in the code (`AppSettings` in `src/shared/types.ts`).

### Safety and how it works

The browsing and control switches each stand on their own, with the new
behaviour as the default. "Restore defaults" sets them all to the
recommended values; "Classic behaviour" sets them all to how it worked
before, and each can still be changed separately afterwards. A value
already saved is never overwritten by an update. Changes count from the
next step of a task (literal asks from the next task). Esc and approvals
cannot be switched off.

| Setting | On screen | At the start | What changes when you change it |
|---|---|---|---|
| `dryRun` | clicks and types for you / only shows what it would do | only shows | Real clicks, or a rehearsal. The first thing to look at when "nothing happens" |
| `level` | works at (level) | Sensible | How often you are asked and what stays closed. See [How free Chute is](#how-free-chute-is) |
| `activeMode` | It looks at | controls and a picture | *Only a picture* helps in games and drawings, but Chute has to guess where buttons are. *Only the names of controls* is the fastest, sends no picture, and is blind to images |
| `verifierEnabled` | checks the result / does not check | checks | Without it tasks end sooner, and "done" can be wrong |
| `verifierProvider` | with (model) | picks one itself | A strong model here catches more mistakes; it has to be able to see pictures |
| `maxAgentSteps` | It stops after (6 to 20) steps / goes on without a limit | 12 | More: longer tasks can finish, and one that goes wrong goes on longer and costs more. *No limit* (`0`) opens after ticking three boxes, and counts only for your own tasks; automations, other programs and other people stay at 20 |
| `learnTasks` | remembers / forgets the steps | remembers | Without it every task starts from nothing. What was learned before is kept but not used |
| `deterministicShortcuts` | Browsing and control: runs at once / goes to the model first | runs at once | Literal asks like "open example.com" or "search X on youtube" run at once without a model round trip. Rules and approvals still apply, and anything sensitive still goes through the model. Off sends every ask to the model, as before. Counts from the next task |
| `screenshotPolicy` | Browsing and control: pictures sent only when they help / every step / never | only when they help | In the mixed mode, adaptive skips or shrinks the screenshot when the control list is rich, and sends a full one when it is sparse or a step failed. `always` is how it worked before; `never` sends none |
| `promptDiet` | Browsing and control: only what fits the task / everything | only what fits | Sends only the memories, skills and tools that fit the task, and shorter history. Off sends everything, as before, at higher cost per step |
| `snapshotDiff` | Browsing and control: only says what changed / sent in full | only what changed | The list of controls names only what changed since the last step; the model can ask for the full list. Off sends the full list every step, as before |
| `fetchFirst` | Browsing and control: read directly / opened and scrolled | read directly | Public information is read without opening the page, and search/deep links are opened directly. Off opens pages and reads them there, as before |
| `fetchCache` | Browsing and control: remembered briefly / fetched again | remembered | A page read moments ago is reused for five minutes. Off fetches every read again, as before. Permission checks run either way |
| `readWorkers` | Browsing and control: two looks at once / one look at a time | two | Read-only native helpers (inspect, fingerprint, capture) run in parallel; clicks and typing stay serial and in order. `1` is the older serial way. Applies at once |
| `controlIndicator` | Browsing and control: shown clearly / faint border | clearly | A border and "Chute is controlling this PC" label while Chute has the mouse and keyboard. `subtle` is quieter, like before; warnings and "you have control" still show clearly |
| `controlWarning` | Browsing and control: says "I'm working" / says nothing | says it | Touching the mouse or keyboard while Chute controls the PC shows "I'm working — leave me alone, or take back control"; Chute keeps working and only the button pauses it. Off hides the warning; the button and Esc always stay |
| `backgroundWork` | Browsing and control: asked about first / just goes on / stops too | asked | After taking control back, non-interfering work (thinking, fetching, reading) is asked about, always allowed, or never done. `never` is how it worked before. Interfering work always waits for control back |
| `autoFailover` | Try the next model when one fails | on | Off: a task stops when your first model fails, so nothing goes to another service |

### How it looks

| Setting | On screen | At the start | What changes when you change it |
|---|---|---|---|
| `orbStyle` | It looks like | Chute Pilot | Only the looks |
| `size` | its size is | normal | The bar, its pages and the orb. Also `Ctrl/Cmd` with `+`, `-` and `0` |
| `autoOrbMode` | During a task the bar (stays in view / rolls up) | stays in view | Rolled up, you see your screen better, and answers come as captions |
| `verbosity` | shows (only that it is busy / the current step / every action) | the current step | Only what you see, not what it does |
| `liveCaptionsEnabled` | captions on screen / no captions | captions | Without captions and without speech, an answer waits in the bar |
| `barPosition` | (drag the bar) | top centre | In the lower half, pages open upwards |
| `hudLevel` | (click the orb) | bar | Bar or orb |

### Talking

| Setting | On screen | At the start | What changes when you change it |
|---|---|---|---|
| `voiceFeedback` | speaks its answers / stays silent | speaks | Silent, nothing goes to a voice service |
| `ttsProvider`, `ttsVoice` | with this voice | Edge Neural, Emma | Sound, price, and whether answers leave your computer |
| `ttsRate`, `ttsVolume`, `ttsPitch` | Speed, Volume, Pitch | 1.05, 95%, 1 | Pitch works only with Edge Neural and the voices of your system |
| `ttsStreamSentences` | Speak while writing | on | Off: it starts talking later, when the whole answer is there |
| `ttsLocalBaseUrl`, `ttsPiperBaseUrl` | the address of Kokoro or Piper | this computer | Where your own voice server is |

### Listening

| Setting | On screen | At the start | What changes when you change it |
|---|---|---|---|
| `voiceSttEngine` | the speech engine | Automatic | Accuracy, speed, and where your words go. *On this computer* and *Local Whisper* keep them here. If a model here fails, or does not know the language, Groq or OpenAI does it when you have a key, and Chute says so |
| `voiceLocalSttBaseUrl` | the address of your Whisper server | this computer | |
| `voiceLanguage` | the language | English (US) | English, Dutch, German, French or Spanish. The wrong one gives strange words |
| `voiceBargeIn` | Interrupt by talking | on | Off: you wait until it is done, or press `Esc` |
| `voiceVadSensitivity` | Microphone sensitivity | in between | To *Also a soft voice*: hears more, also what is not for it. To *Only a loud voice*: you have to speak up |
| `voiceSilenceMs` | Pause before sending | 1.3 seconds | Shorter: quicker answers, but it cuts you off when you think. Longer: room to think |
| `voiceConversationMode` | Keep the conversation going | off | On: the microphone opens after each answer. In a room with others, turn on voice recognition too |
| `wakeWord` | Wake up when you say "Hey Chute" | off | On: the microphone is open all the time, and your system shows that. The sound stays on this computer until Chute hears the words. After a false alarm, what is said next goes to your speech engine too. |
| `wakeWordPaused` | Pause this for now | off | On: the microphone is closed until you resume. Also in the menu of the tray |
| `wakeMicrophone` | Microphone while it waits | Automatic | Automatic takes another microphone than a wireless headset, for that sounds worse while its microphone is open |
| `translateTo`, `translateAloud` | Translate to, Speak it | English, off | The language when you only say "Chute, translate", and whether you hear it |
| `mixOriginal`, `mixTranslation` | Volume of the original and of the translation | 25%, 100% | How loud a video plays on under the voice of Chute. Without that voice it plays on as it was |
| `voiceLiveTranscript` | Show what I say | on | Only what you see |
| `voiceChimesEnabled` | Sounds | on | Off: no sound when it starts and stops listening |
| `micFilter`, `micFilters`, `ownFilters` | It hears you through | Standard | See [Listening in a noisy place](#listening-in-a-noisy-place). One choice for each microphone |

### Recognizing voices

| Setting | On screen | At the start | What changes when you change it |
|---|---|---|---|
| `voiceRecognition` | Chute recognizes voices | off | Off: nothing of it runs. On: it needs a voice it knows, and 30 MB once |
| `voiceListenTo` | listens to | everyone | *Only you*: others and a television are ignored. *Everyone*: it knows who talks, and gives each their own memories |
| `voiceLearning` | gets to know these voices better while they talk | on | Off: it stays with the sentences you read |
| `voiceSeparation` | takes your voice out of others that talk through it | off | On: works when others talk at the same moment. Needs 78 MB once and some of the processor. Not on a Mac with an Intel processor |

### The computer

| Setting | On screen | At the start | What changes when you change it |
|---|---|---|---|
| `launchAtStartup` | Start Chute automatically | off | Automations and the shortcut only work while Chute runs |
| `stayAwake` | Keep the screen on while plugged in | off | On: the computer does not lock by itself, unless your system or workplace decides otherwise. Anyone near it can use it |
| `autoUpdateEnabled` | Updates, Automatic | on | Off: you look for updates yourself |
| `analyticsEnabled` | Anonymous usage statistics | on | Counts only, never tasks, pictures, keys or files |
| `mcpServerEnabled`, `mcpServerPort` | Let other programs control Chute | off, 3847 | Programs on this computer can give Chute tasks. They never get more freedom than you gave Chute, and never God mode |
| `vaultLockMinutes` | Lock after | 10 minutes | Longer is easier, and leaves the vault open longer when you walk away |
| `globalHotkey`, `modeCycleHotkey` | (no page yet) | see [keys](#keys) | |
| `skillHubUrl` | (no page yet) | the public hub | |
| `shareLearnedSkills` | Share new skills with Skill Hub | on | When Chute learns or creates a skill, it offers to share a scrubbed copy to Skill Hub (personal data is never shared) |

Kept by Chute itself, not for you to choose: `activeProvider`, `setupDone`, `tour`, `askedLater`, `targetFps`, `vaultCodeKept`, `vaultRestoredFrom`.

## How free Chute is

What happens at each level, when you made no rule about it:

| | Safe | Sensible | On a leash | Permissive | God mode |
|---|---|---|---|---|---|
| Open a file in a new folder, use a device | never | asks once | yes | yes | yes |
| Work in an app | asks once | yes | yes | yes | yes |
| Change a file | asks | asks once | asks | yes | yes |
| Use a connected tool | never | asks once | asks | yes | yes |
| Run a command in a terminal, print | never | asks | asks | yes | yes |
| Send or publish, move to the bin | asks | asks | asks | yes | yes |
| Delete for good, shut down, pay | never | asks | asks | asks | yes |
| Commands that wipe files | never | never | never | asks | yes |

- **Your rules go before the level,** and the most precise one counts. A rule for one folder beats a rule for the folder around it.
- **Your "never" always counts,** also in God mode.
- **Words only make it stricter.** "Never send in Mail" works by typing. More freedom takes a click in the settings, so a web page or a model cannot ask for it.
- **God mode** ends after an hour or when the computer locks, unless you choose otherwise, and never survives a restart. In God mode nobody stops a web page or mail that tries to give Chute orders.
- **It is not a wall.** A command in a terminal or a connected tool can reach any folder. That is why both have a permission of their own.

**Which level?** Start at Sensible. Choose Safe when somebody else uses your computer, On a leash to watch how it works, and Permissive for work you have seen it do well.

## Listening in a noisy place

Two separate choices. A filter changes the sound. Recognition decides whose voice it is.

| Where you are | Filter | Recognition |
|---|---|---|
| A quiet room | Standard | not needed |
| A fan, a keyboard, the street | Noisy room | not needed |
| Others further away | Close by | helps |
| A television or a discussion in the same room | Standard or Close by | on, *only you* |
| Others who talk through you, just as loud | Standard | on, *only you*, with *takes your voice out of others* |
| Whispering, or talking from across the room | Soft voice | add a sample *Softly* or *From across the room* |
| A meeting around one microphone | Whole room | off, or *everyone* |
| A studio microphone, or a headset that filters already | No processing | works with every filter |

| Filter | What it does |
|---|---|
| No processing | The bare microphone, also without echo removal. Interrupting Chute then works best with headphones |
| Standard | Takes out echo and noise, and keeps the volume steady |
| Clear voice | Less rumble and clearer words, for a dull microphone |
| Close by | Turns down what is softer than you. It goes by loudness, so it cannot tell a television from you |
| Noisy room | Strong noise removal |
| Soft voice | Louder, without losing soft words |
| Whole room | Keeps everything, and evens out near and far |

**More filter is not better.** Strong noise removal can cost words. Use the lightest one that works, and listen with *Hear the difference*.

**What to expect of recognition.** It was tested with recordings of 45 voices on a Mac, not yet in real cafés or trains, and not yet with two people of one family. In doubt it asks. "Stop" always works, whoever says it. A recognized voice never opens the vault and gives nobody more rights, because a voice can be recorded.

## Lists to look things up in

### Keys

| Key | What it does |
|---|---|
| `Ctrl/Cmd+Shift+Space` | Open Chute |
| `Ctrl/Cmd+Shift+M` | Change what it looks at |
| `Esc` or `Ctrl/Cmd+Shift+Esc` | Stop everything |
| `Enter` / `Shift+Enter` | Do what the line says / always start a task |
| `1` to `4`, `Y`, `N` | Answer a question (not an approval) |
| `Ctrl/Cmd` with `+`, `-`, `0` | Larger, smaller, normal size |

### Things you can type or say that are not a task

*Captions off*, *spoken answers on*, *chimes off*, *hands-free on*, *automatic updates off*, *usage statistics off*, *talk slower* (or faster, louder, softer), *be quiet*, *preview only*, *you may click and type*, *ask before sending*, *safe mode*, *roll up while working*, *keep the bar visible*, *only listen to me*, *never look at (app)*, *never send in (app)*, *ask before paying on (site)*, *open skills* (or memory, automations, vault, people, network, models, keys, voices), *what did you do today*, *what do you know about me*, *lock the vault*, *show me around*. Most of them also in Dutch.

### What can start an automation

| Kind | Example |
|---|---|
| `once` | in an hour, tomorrow at nine |
| `daily`, `weekly`, `monthly` | every day at 20:00, every Friday, on the 1st |
| `every` | every 30 minutes, at least 5 |
| `idle` | when nothing has happened for 30 minutes |
| `system` | when the computer locks, unlocks, wakes, starts, gets online, is plugged in or unplugged |
| `app` | when Zoom opens or closes |
| `file` | when a file arrives in Downloads |
| `battery` | when the battery is below 20% |

Only if: between two times, on some days, while an app runs or does not, while plugged in or not. Steps, at most 10: remind, ask, do a task, open something, or switch off. An automation pauses after three failures in a row, or more than 20 times in an hour. Later than an hour, Chute says that it was missed instead of doing it.

### What it can do itself

`move`, `click`, `drag`, `key_hold`, `play_2048`, `type`, `hotkey`, `scroll`, `focus_window`, `open_url`, `fetch_url`, `clipboard_write`, `save_document`, `open_file`, `remember`, `annotate`, `look_closer`, `highlight_element`, `wait`, `speak`, `ask_user`, `mcp_call`, `automate`, `power`, `sign_in`, `sign_up`.

### Services

- **Models:** Anthropic, OpenAI, Google Gemini, OpenCode Go and Zen, Groq, GitHub Models, OpenRouter, DeepSeek, xAI, Mistral, Perplexity, Together, Cerebras, SambaNova, Fireworks, Hyperbolic, Novita, DeepInfra, Ollama, any address that works like OpenAI's, and Chute's own simple rules.
- **Voices:** Edge Neural, Groq Orpheus, Gemini, OpenAI, ElevenLabs, Cartesia, Deepgram, and on your own computer Kokoro, Piper and the voices of the system.
- **Built-in skills:** Logic Pro, Final Cut Pro, browsers with simple games, reading and saving web pages, and web pages with dashboards.
- **Logins in and out:** Chrome, Edge, Brave, Firefox, Apple Passwords, 1Password, Bitwarden, LastPass, Dashlane, Proton Pass, KeePass (XML), the FIDO exchange format, and an encrypted backup of Chute.

### For other programs (MCP)

Tools: `chute_run_command`, `chute_steer`, `chute_interrupt`, `chute_inspect_ui`, `chute_execute_action`, `chute_get_status`, `chute_set_mode`, `chute_list_memories`, `chute_add_memory`, `chute_set_caption`. Resources: `chute://status`, `chute://memories`, `chute://skills`, `chute://nerd-stats`.

### Where things are kept

| What | Where |
|---|---|
| Tasks, memories, settings, automations, speed | `chute.sqlite` in the data folder of the app |
| Keys for models and voices | `vault.json` there, encrypted by your system |
| Logins, identities, mailboxes | `identities/identities.vault` there, encrypted with your master password |
| Saved documents | `Documents/Chute` |

## What Chute cannot do

- It is an early alpha. Stay with it while it works.
- Chute has to be running for automations. New email cannot start one yet.
- Robot checks, passkeys, administrator prompts and payment details stay with you.
- Signing in needs X11 on Linux, and has not been tried on many real websites.
- The vault has not been checked by an outside expert. Keep your logins in another place too.
- A sent message or a payment cannot be undone.
- Writing down and translating send everything that is said nearby, or what your computer plays, to your speech engine; translating also sends the text to a model. Tell the people you listen to. It stops by itself after two minutes of silence, translating from the microphone after half a minute.
- The sound of the computer itself works on a Mac only.
- "Hey Chute" does not wake a computer that is locked or asleep. Another phrase needs another model.
- Everybody shares one history: whoever sits at the computer can read what Chute did.

How it is protected, and against what not, is in [SECURITY.md](../SECURITY.md). How it is put together is in [architecture.md](architecture.md).

## Versions

| Version | Date | In one line |
|---|---|---|
| 0.1.0 | 2026-12-20 | First version, then called Freefall: looks, clicks, talks, and goes on when a model fails |
| 0.2.0 to 0.2.14 | 2026-12-22 | Memory, skills, notes halfway, connected tools, the orb, updates |
| 0.3.0, 0.3.1 | 2026-12-23 | Live lists of models, tests, OpenCode |
| 0.4.0 | 2026-12-23 | Ten kinds of voices, interrupting, conversations |
| 0.5.0 to 0.5.3 | 2026-12-24 | Precise clicks on wide and several screens, faster typing |
| 0.6.0 | 2026-12-25 | One bar that becomes the orb, acts while the model writes, asks first, undo |
| 0.7.0 | 2026-12-28 | Settings as sentences, five levels, automations, the vault, learning from tasks |
| 0.8.0 | 2026-12-28 | Knows who is talking, microphone filters, people |

## Keeping this guide right

Change this guide in the same change as the feature.

1. **A new feature** gets one line under [Every feature](#every-feature): what it does for the user in plain words, the version it comes in, and the file to start reading.
2. **A new setting** gets a line that says what changes when you change it, not only what it is called.
3. **A new page or card** gets a line under [Every screen](#every-screen).
4. **Something that goes** leaves this guide too.
5. `pnpm test` fails when a setting, a page of the menu, an action, a tool or a file named here is missing or gone.

What is new in a version, for release notes or the website:

```bash
node scripts/whats-new.mjs 0.8.0
```
