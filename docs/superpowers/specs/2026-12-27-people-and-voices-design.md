# People, their voices, and microphone filters

Date: 2026-12-27. Status: approved, except what was added at the user's request afterwards: the switch for the whole of voice recognition, and "Microphone filters".

## Why

Chute takes every sound that is loud enough for a person. A television or radio ends up in commands, keeps a turn open because the room never goes quiet, and stops Chute while it speaks. Chute should know who is talking, follow only the people the user chose, and get better at it by being used. Whoever talks to it gets their own memories, language and voice.

## Goals

- Recognize the user's voice, and take it out of a mix with other voices.
- A switch for whom Chute listens to: everyone, only me, or chosen people.
- People, each with one or more voice profiles.
- Learning during use, and a page to make and improve a voice profile.
- Voice recognition as an option: fully on, or fully off.
- Microphone filters that work by themselves, without recognizing anybody; together with recognition; or no processing at all.
- On this computer, free, and as quick as today.

**Not a goal:** voice as a lock. A voice can be recorded and played back, so a recognized voice never opens the vault, gives a permission or approves anything.

**It has failed when** the user must repeat themselves because Chute does not believe it is them, when answers come noticeably later, or when a television teaches Chute its voice.

## Two separate choices

| | Recognition off | Recognition on |
|---|---|---|
| **No processing** | the bare microphone | the bare microphone, but only the chosen people |
| **A filter** | today, or better for the room | both together |

**Voice recognition is off until the user turns it on**, with one switch: "Chute recognizes voices". Off means off: no process, no model in memory, no download, no name in the caption, and no question about who spoke. Everything said is then handled as today. Turning it off keeps the voice profiles, and says so, with a button beside it to remove them and the downloaded models. People can exist without it; then the person is chosen by hand.

## Microphone filters

They work on the sound itself, as in a mixing desk, and need no download, no profile and no internet. The settings say: "Chute hears you through [Standard]."

| Filter | For | What it does |
|---|---|---|
| **No processing** | a good microphone, or sound that is already processed | nothing at all: also no echo removal, noise removal or volume by the system |
| **Standard** | most rooms; the start for everybody | as today: echo, noise and volume |
| **Clear voice** | a dull or booming microphone | takes out rumble, lifts what makes words clear, evens out loud and soft |
| **Close by** | others or a television further away | lets through what is close and loud, turns the rest down between words |
| **Noisy room** | a fan, keyboard, street | strong noise removal, narrower sound |
| **Soft voice** | talking softly, or from a distance | more volume, without cutting off soft words |
| **Whole room** | several people around one microphone | keeps everything, evens out who sits near and far |
| **My own** | | starts as a copy of one of these |

- **My own** has sliders in plain words: low rumble, sharpness, hissing s, background between words, noise removal, evenness, volume, and echo removal on or off. Filters can be named and there can be several.
- **Hear the difference:** record five seconds and play them with and without the filter. That recording is not kept.
- The choice is remembered for each microphone, so a headset and the laptop can differ. The switch next to the microphone icon has it too.
- A filter is honest about its limit: it goes by loudness and pitch, so "Close by" makes a television softer but cannot tell its voices from the user's. That takes recognition.
- With "No processing" Chute hears its own voice from the loudspeaker. The settings say that interrupting it by talking then works best with headphones.
- **Together with recognition,** the voice is recognized from the sound before the filter, so another filter never makes Chute forget somebody. The filter is for what the speech engine gets. A voice profile covers sound with and without echo removal.
- Stronger is not better for a speech engine: noise removal can make it understand less. Each filter is measured with speech in Dutch and English, and one that makes words worse in the room it is meant for does not ship.

## What the user sees

A new line on the settings page, **People**, and one sentence under it:

```
People                                         You and Anna  >
Chute listens to [everyone | only me | you and Anna].
```

The page of one person:

```
Chute > People > RJ
  Name               RJ
  Speaks             Dutch
  Chute answers with Emma, normal speed
  Voice              Knows it well. 34 s read aloud, 12 moments learned   >
  Remembers          4 things                                             >
  Identity for sites Personal
```

The first person is the owner. Typed commands count as the owner's, unless another person is chosen by hand on this page; that ends when the computer locks or Chute stops.

### Making a voice profile, about 30 seconds

1. One page says what is kept, where, and how to remove it. The person whose voice it is ticks that they agree. Somebody else's voice cannot be added from a recording or from history.
2. Six short sentences to read, in the person's own language. Each is checked at once: too soft, too loud, or another voice in the background means reading that one again, with the reason.
3. Talk freely for a moment. A meter shows how sure Chute is, live. Turning the television on here shows the difference.
4. Chute asks whom it should listen to from now on, with "only me" as the suggestion.

**Improving:** "Add a sample" on the same page, with ideas: another microphone, softly, from across the room, with a cold.

### While talking

The caption shows the name when more than one person is known. Three outcomes:

| Chute is | Then |
|---|---|
| sure it is somebody it listens to | goes on as today |
| sure it is somebody else, or a television | does nothing. The microphone icon shows for a moment that it heard another voice |
| in doubt | shows the words with **That was me** and **Not me**. Without an answer in 8 seconds nothing happens |

- Those buttons work by hand only. "That was me" runs the command and, when the sound was good enough, teaches the voice.
- Below about 1.2 seconds of speech a voice cannot be told reliably. A short command counts as from the person who was recognized last, when that was less than 20 seconds ago and the voice does not clearly differ. Otherwise it is in doubt.
- **"Stop" always works**, whoever says it. It is short, so it is always written out.
- Switching to more people is done by hand. A sentence, spoken or typed, can only make it stricter: "only listen to me".

## Somebody else

| | Owner | Another person | Unknown voice, with "everyone" |
|---|---|---|---|
| Memories read and saved | own and shared | own and shared | shared are read, none saved |
| Language and spoken voice | own | own | the owner's |
| Logins and vault | as today | only with the owner's yes on the screen, each time | same |
| Permissions | the chosen level | never freer than Sensible; God mode does not count | same |
| What the user approved with "always" | counts | does not count; "never" does | same |
| Making automations, changing settings | as today | the owner approves on the screen | same |

- What exists now belongs to the owner. A memory can be made shared with one click, such as the address of Home Assistant.
- Without a single voice profile there are no unknown voices, and everything works as it does today.
- A yes on the screen counts as the owner's: Chute cannot see who clicks.
- Programs that control Chute see the owner's and the shared memories, as today, and never another person's.
- Steps that Chute learned from a task belong to the person who asked for it.
- "What Chute did" stays one list, with the name at each task. This is one computer account: whoever sits at it can read it. The page says so.

## How it works

```
microphone -> echo and noise removal (unless "No processing") -> 16 kHz samples
   -> is this speech?          every 32 ms
   -> whose voice is it?       after 1.2 s of speech, then each 0.5 s
   -> only when voices mix: separate them, and keep the right one
   -> microphone filter        the one that was chosen
   -> speech engine (as today), only with speech of somebody Chute listens to
```

- **The end of a turn** follows the voice, not the room: it ends when *that person* stops talking, also with a television on.
- **Speech that is clearly from somebody else never goes to an online speech engine**, unless Chute listens to everyone. Chute waits with sending until it knows. Two exceptions, because their words are needed: a sound too short to recognize, which could be "stop", and speech in doubt, for the question "was that you?". With a speech engine on this computer nothing leaves it at all. Live words start a little later for it, about half a second. The final text does not.
- **Parts by others** are cut out of the turn. Separating voices is heavy, so it is only for speech that overlaps.
- **Separating starts at once** when other voices were heard in the last minute, and otherwise with the first sign of a second voice. It then works while the person talks, so little is left to do at the end. When it cannot keep up, Chute uses the cut version instead of waiting.
- **The language** is that of whoever was recognized last. If it turns out to be another person with another language, the final text is made again in theirs.
- **Talking over Chute** pauses its voice at once, as now. If it is not somebody it listens to, it goes on where it was. After two false pauses in one answer it wants a full second of the right voice first.
- Echo removal cannot take out a television, and is not needed for it here. Chute's own voice is still recognized as today, and is also kept as a known voice that never counts as a person.

### Learning during use

Only from speech that meets all of these: at least 3 seconds, one voice, good quality, Chute not speaking, and a score well above what is needed to be accepted.

- It is compared with the **sentences read aloud**, never only with what was learned later, so a profile cannot drift step by step towards another voice.
- What was read aloud always weighs at least half. At most 20 learned moments are kept; a new one replaces the one it adds least to.
- A moment that resembles another known person is not learned.
- On by default, with a switch, and one button to forget everything learned during use.

### Models

| Task | First choice | Size | Licence |
|---|---|---|---|
| Is this speech | Silero VAD | 2 MB | MIT |
| Whose voice | CAM++ from 3D-Speaker, Chinese and English (chosen by measuring) | 28 MB | Apache 2.0 |
| Separate voices | VoxLock, 8-bit | 78 MB | Apache 2.0 |

- They run in a process of their own, like the vault and the network scan, so the window never stutters. It starts with the microphone and stops after 10 minutes without use. With the microphone closed it costs nothing.
- They are not in the installer. Chute gets the recognition model when the first profile is made, and the one for separating voices when that is turned on; straight from their makers, checked against a hash that is in the app. After that no internet is needed.
- Each profile says which model made it. The recording of the read sentences is kept as well, encrypted, so a better model later does not mean reading again.

### Where it is kept

- People and whose memory is whose: in the database. Nothing about a voice is in there.
- Voice profiles: a separate file, encrypted through the system like the API keys. Without encryption by the system, Chute does not make voice profiles and says why.
- During use only the numbers that describe a voice are kept, not the sound. Nothing of a profile is uploaded, logged, put in statistics or given to a model or another program.
- Removing a person removes voice, recording and memories at once, after one question.

## Approaches

- **Own chain with open models on this computer (chosen).** Free, private, works offline, and separating voices can be left out on a slow computer. More to build, and accuracy has to be measured by ourselves.
- **Picovoice Eagle.** Less work for recognition. Needs an account and a key that is checked online, its free use seems limited to about 5 hours a month, and it does not separate voices.
- **An online service.** Nothing found that is free with generous limits. It would also send everything in the room away and add delay to each sentence.
- **Always separating.** Simpler than deciding when, but takes most of a processor core whenever the microphone is open.

## Built in four steps, each usable by itself

0. **Measure first.** Done on the Mac, see below. Still to do: Windows, and real microphones.
1. **Microphone filters**, because they build the path for the sound that the rest uses.
2. **People and recognition.** Done, see the [plan](../plans/2026-12-28-people-and-recognition.md) for what was measured and decided differently. The switch for all of it, people page, voice profile, the switch, the three outcomes, end of turn by voice, separate memories, language and spoken voice, and the table under "Somebody else".
3. **Learning during use**, and adding samples. Done, see the [plan](../plans/2026-12-28-learning-during-use.md).
4. **Separating voices that overlap.** Comes with a native part for each system. Done, see the [plan](../plans/2026-12-28-separating-voices.md).

## Numbers to reach

| | At most |
|---|---|
| Television or another person accepted, 2 s of speech or more | 1 in 100 |
| The right person refused outright, 2 s or more | 1 in 100 |
| The right person asked "was that you?" | 4 in 100 |
| Extra time after the last word, without separating | 100 ms |
| Extra time after the last word, with separating | 300 ms |
| Processor use with the microphone closed | none |

### Measured on 2026-12-27, on the Mac (M3)

Public audiobook recordings: 15 Dutch and 30 English voices known to the system from 30 seconds, and tested on another book by the same reader, against each other's voices. "Television" is somebody else's voice, made narrow and echoing as from a loudspeaker.

| 2 seconds of speech | Dutch | English |
|---|---|---|
| The right person accepted | 100% (120 of 120) | 98.8% |
| Asked "was that you?" | 0% | 1.2% |
| Refused outright | 0% | 0% |
| Somebody else accepted | 0.55% | 0.30% |
| Somebody else, asked about | 5.3% | 4.4% |
| Right person refused, television 10 dB softer | 2.5% | 5.8% |

- Two other models did clearly worse in Dutch: 4.2% and 7.5% missed where this one missed none.
- **One second is still useful:** 97.5% accepted in Dutch, 94.6% in English, nobody else above 0.4%. The rule for short commands can be milder than assumed.
- **A mix needs separating.** With a television as loud as the user, 13% (Dutch) and 8% (English) were still recognized; after separating, 93% and 97%.
- **Separating alone is not enough.** With only a television on, it left sound at 14 dB below in Dutch and 27 dB in English, and in the worst cases 5 dB. So recognition always decides too. What leaked was taken for the user in 1 of 180 cases.
- **Speed:** recognizing 2 seconds takes 30 ms native and 32 to 56 ms as WebAssembly. Separating takes 35% of a core native; as WebAssembly 165% on one thread, and 75% on four.
- So recognition runs as WebAssembly, the same on each system. Separating voices needs a native part, 25 to 87 MB unpacked for each system, and about 300 MB of memory while it works. That is why it is the last step and a choice of its own.

One English voice was left out: two models agreed that its recordings do not sound like one person. The scores for "sure" and "doubt" were chosen on these same recordings, so real use will be somewhat worse. **Not measured:** real microphones and rooms, Windows, children, a cold, and what separating does to the words a speech engine writes down. Audiobooks are cleaner than a living room. Those are checked in step 2 with the user, before step 3 starts.

## Tests

- Everything around the models with a stand-in that says whose voice it is: the three outcomes, short commands, "stop", end of turn with a television on, talking over Chute, a change of language.
- Speech clearly from somebody else never leaves the computer; only the two exceptions named above do.
- Every combination of filter and recognition, and no processing. With recognition off, no process, model or download, and the same behaviour as 0.7.0.
- Another filter does not change who is recognized.
- Every cell of the table under "Somebody else", also through automations and connected programs.
- Learning: a slow change towards another voice never gets in; forgetting brings back exactly what was read aloud.
- Nothing about a voice in the database, logs, statistics, or what a model gets.
- Data of 0.7.0 is carried over; without a voice profile nothing changes.
- The models themselves: a small set of public recordings with the numbers above.
- By the user: with the television on, on the Mac and on Windows.

## My calls, to check

- Voice recognition starts turned off, and turning it off keeps the profiles until they are removed.
- The list of filters, Standard as the start, and one choice for each microphone.
- Filters are built first.
- Unknown voices with "everyone" get the shared memories but save none.
- Another person never gets more freedom than Sensible, and never a login without the owner's yes.
- Typed commands are the owner's.
- History is one list for everybody.
- The recording of the read sentences is kept, encrypted.
- Learning during use is on by default.
- A sound shorter than 1.2 seconds, and speech in doubt, may go to the online speech engine.
- The times: 1.2, 3, 8 and 20 seconds, and 10 minutes.

## Left to the builder

The exact scores for sure and doubt, from the measurements. How samples are taken from the microphone. Names in the code, the layout of the pages within the present style, and which sentences are read aloud.

## Not in this version

Separate logins, permissions and history for each person; opening anything with a voice; a wake word; writing out conversations with names; the same profile on two computers.

## Sources

- VoxLock: [paper](https://arxiv.org/abs/2610.40727), [model](https://huggingface.co/arbazsiddiqui/voxlock)
- Voice models: [3D-Speaker](https://github.com/modelscope/3D-Speaker), [WeSpeaker](https://wenet-e2e.github.io/wespeaker/pretrained.html)
- Short speech is harder: [ERes2NetV2](https://arxiv.org/abs/2406.02167)
- Privacy: [EDPB on voice assistants](https://www.edpb.europa.eu/system/files/2021-07/edpb_guidelines_202102_on_vva_v2.0_adopted_en.pdf)
- [Picovoice limits](https://picovoice.ai/docs/faq/general)
