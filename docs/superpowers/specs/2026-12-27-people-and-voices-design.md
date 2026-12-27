# People and their voices

Date: 2026-12-27. Status: waiting for approval.

## Why

Chute takes every sound that is loud enough for a person. A television or radio ends up in commands, keeps a turn open because the room never goes quiet, and stops Chute while it speaks. Chute should know who is talking, follow only the people the user chose, and get better at it by being used. Whoever talks to it gets their own memories, language and voice.

## Goals

- Recognize the user's voice, and take it out of a mix with other voices.
- A switch for whom Chute listens to: everyone, only me, or chosen people.
- People, each with one or more voice profiles.
- Learning during use, and a page to make and improve a voice profile.
- On this computer, free, and as quick as today.

**Not a goal:** voice as a lock. A voice can be recorded and played back, so a recognized voice never opens the vault, gives a permission or approves anything.

**It has failed when** the user must repeat themselves because Chute does not believe it is them, when answers come noticeably later, or when a television teaches Chute its voice.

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
microphone -> echo and noise removal (as today) -> 16 kHz samples
   -> is this speech?          every 32 ms
   -> whose voice is it?       after 1.2 s of speech, then each 0.5 s
   -> only when voices mix: filter out the others
   -> speech engine (as today), only with speech of somebody Chute listens to
```

- **The end of a turn** follows the voice, not the room: it ends when *that person* stops talking, also with a television on.
- **Speech that is clearly from somebody else never goes to an online speech engine**, unless Chute listens to everyone. Chute waits with sending until it knows. Two exceptions, because their words are needed: a sound too short to recognize, which could be "stop", and speech in doubt, for the question "was that you?". With a speech engine on this computer nothing leaves it at all. Live words start a little later for it, about half a second. The final text does not.
- **Parts by others** are cut out of the turn. The heavy filter is only for speech that overlaps.
- **The filter starts at once** when other voices were heard in the last minute, and otherwise with the first sign of a second voice. It then works while the person talks, so little is left to do at the end. When it cannot keep up, Chute uses the cut version instead of waiting.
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
| Whose voice | CAM++ from 3D-Speaker, or the WeSpeaker one trained on VoxCeleb | 28 MB | Apache 2.0 |
| Filter out other voices | VoxLock, 16-bit or 8-bit | 39 to 67 MB | Apache 2.0 |

- They run in a process of their own, like the vault and the network scan, so the window never stutters. It starts with the microphone and stops after 10 minutes without use. With the microphone closed it costs nothing.
- They are not in the installer. Chute gets the recognition model when the first profile is made, and the filter when it is turned on; both from Chute's own releases, checked against a hash that is in the app. After that no internet is needed.
- Each profile says which model made it. The recording of the read sentences is kept as well, encrypted, so a better model later does not mean reading again.

### Where it is kept

- People and whose memory is whose: in the database. Nothing about a voice is in there.
- Voice profiles: a separate file, encrypted through the system like the API keys. Without encryption by the system, Chute does not make voice profiles and says why.
- During use only the numbers that describe a voice are kept, not the sound. Nothing of a profile is uploaded, logged, put in statistics or given to a model or another program.
- Removing a person removes voice, recording and memories at once, after one question.

## Approaches

- **Own chain with open models on this computer (chosen).** Free, private, works offline, and the filter can be left out on a slow computer. More to build, and accuracy has to be measured by ourselves.
- **Picovoice Eagle.** Less work for recognition. Needs an account and a key that is checked online, its free use seems limited to about 5 hours a month, and it does not filter voices.
- **An online service.** Nothing found that is free with generous limits. It would also send everything in the room away and add delay to each sentence.
- **Always filtering.** Simpler than deciding when, but takes most of a processor core whenever the microphone is open.

## Built in three steps, each usable by itself

0. **Measure first.** One day of work decides the models, and whether they run as WebAssembly or need a part for each system. If the recognition model misses the numbers below, this design comes back to the user before anything is built on it.
1. **People and recognition.** People page, voice profile, the switch, the three outcomes, end of turn by voice, separate memories, language and spoken voice, and the table under "Somebody else".
2. **Learning during use**, and adding samples.
3. **Filtering out other voices.**

## Numbers to reach

| | At most |
|---|---|
| Television or another person accepted, 2 s of speech or more | 1 in 100 |
| The right person refused outright, 2 s or more | 1 in 100 |
| The right person asked "was that you?" | 4 in 100 |
| Extra time after the last word, without filter | 100 ms |
| Extra time after the last word, with filter | 300 ms |
| Processor use with the microphone closed | none |

Measured on this Mac and on the Windows computer, in Dutch and English, with public recordings mixed with television sound at several volumes. The published numbers of these models are mostly for English and Chinese, so Dutch is measured separately.

## Tests

- Everything around the models with a stand-in that says whose voice it is: the three outcomes, short commands, "stop", end of turn with a television on, talking over Chute, a change of language.
- Speech clearly from somebody else never leaves the computer; only the two exceptions named above do.
- Every cell of the table under "Somebody else", also through automations and connected programs.
- Learning: a slow change towards another voice never gets in; forgetting brings back exactly what was read aloud.
- Nothing about a voice in the database, logs, statistics, or what a model gets.
- Data of 0.7.0 is carried over; without a voice profile nothing changes.
- The models themselves: a small set of public recordings with the numbers above.
- By the user: with the television on, on the Mac and on Windows.

## My calls, to check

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
