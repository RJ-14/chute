# Learning During Use Implementation Plan

**Goal:** Chute gets better at a voice by being talked to, and by samples somebody adds, without ever drifting towards another voice.

**Architecture:** What was read aloud stays the yardstick: every new moment is compared with that and nothing else. The process already hears the whole turn, so it also makes the print of it. `main/voice/learning.ts` decides, without knowing about processes or files, whether a moment is kept, which one goes, and what the voice looks like then. Learned moments are in a file of their own, so forgetting them is removing that file.

**Tech Stack:** TypeScript, React, Vitest. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-27-people-and-voices-design.md`, "Learning during use", step 3 of four.

## Global Constraints

- Only from at least 3 seconds of speech, by one voice, while Chute is not speaking, that scores well above what is needed to be accepted.
- Compared with the sentences read aloud, never with what was learned.
- What was read weighs at least half. At most 20 moments; a new one takes the place of the one that adds least.
- A moment that resembles another known person, or Chute, is not learned.
- Only the numbers that describe a voice are kept, not the sound. Encrypted, like the rest of the profile.
- On by default with a switch; one button forgets everything learned. Without recognition nothing is learned.
- "That was me" teaches too, when the sound was good enough.

## Measured first, and decided from it

43 readers, 30 seconds read, moments and tests from another book, in three kinds of rooms (same, other room, other room with noise). Others are of the same language.

| Moments that pass | own, same / room / noise | others |
|---|---|---|
| at 0.50 | 99 / 97 / 62% | 0.239% |
| at 0.55 | 98 / 95 / 45% | 0.066% |
| **at 0.60** | 95 / 91 / 26% | **0.014%** |

| Accepted afterwards | same | room | noise |
|---|---|---|---|
| Only what was read: own / others | 97.7 / 0.39% | 95.8 / 0.56% | 58.4 / 0.28% |
| With 19 moments, mean made to full length | 99.5 / 0.67% | 98.1 / 1.02% | 72.8 / 0.61% |
| **With 19 moments, plain mean** | 99.3 / 0.46% | 97.9 / 0.78% | 68.8 / 0.48% |

- **A moment has to score 0.60** against what was read.
- **The plain mean** of the groups is used as it is, not stretched to length 1. A mean of many prints looks a bit like everybody; leaving it shorter takes most of that back.
- **Compared with what was learned instead of read,** a voice that slowly changes into another one was let in 98% of the time at the end. Compared with what was read: 12%.
- **How much noise may be in a moment** is less strict than for reading aloud (6 dB instead of 12): noisy moments teach most, and the score says already whose they are.

## Rulings on the design

- **After "That was me"** the score may be as low as 0.30: that is what the button is for. All other conditions stay.
- **A turn in which Chute was interrupted** teaches nothing: its own voice may be in it.
- **Samples** are in a situation: another microphone, softly, from across the room, with a cold. Each is two sentences read aloud, so they belong to the yardstick. The same situation again replaces the old one.
- **Reading the six sentences again** starts over: samples and learned moments go.

## Review Focus

- "That was me" long after, twice, or after recognition was switched off: nothing is learned from a turn that is gone.
- Somebody is removed, or the voice is read again, while a moment is being judged.
- The file with moments is damaged or belongs to an older profile: only what was read counts, and nothing breaks.
- The switch is off: not one print is made for it.
- Learning during a turn changes nothing about that turn.

---

### Task 1: What is kept

**Files:** Create `src/main/voice/learning.ts`; test `tests/voice-learning.test.ts`

**Produces:** `LEARN_FROM = 0.6`, `MOST = 20`, `voiceOf(read: Float32Array[], extra: Float32Array[][], learned: Float32Array[]): Float32Array`, `yardstick(read, extra): Float32Array`, `keep(learned: Moment[], next: Moment): Moment[]`, `mayLearn(e: Examined, o: { yardstick; others: Float32Array[]; byHand: boolean }): boolean`, `interface Moment { print: Float32Array; at: number }`

- [x] Tests: each condition by itself; read weighs half or more with any number of moments; without moments the voice is exactly the one that was read; the moment that adds least goes; a voice that changes step by step never gets in.

### Task 2: The print of a turn, and the files

**Files:** Modify `src/main/voice/{pieces,examine,process,profiles,service}.ts`, `src/shared/{voice,voiceTurn}.ts`, `src/shared/types.ts`, `src/main/index.ts`; test `tests/voice-service.test.ts`, `tests/voice-engine.test.ts`

**Produces:** requests `learn { turn, member, later? }`, `agreed { turn }`, `forgetLearned { member }`, `addSample { member, about, samples }`, and `examine` with `adding?: string`; `Turn.clean: boolean`; `VoiceState.profiles[id]: { seconds, madeAt, learned, samples }`; the setting `voiceLearning: boolean`.

- [x] Tests: the review focus above; a print of a turn equals the one of the same sound examined; moments are encrypted and tied to their profile; forgetting gives exactly the voice from before.

### Task 3: From talking to learning

**Files:** Modify `src/renderer/audio/{recognizer,voicePipeline}.ts`, `src/renderer/hud/useVoiceInput.ts`; test `tests/functional/recognition.test.tsx`

- [x] Tests: a clean turn of three seconds teaches; a short one, one with a television, one that interrupted Chute, noise without words and an unknown voice do not; "That was me" does, "Not me" and no answer do not.

### Task 4: The screens

**Files:** Modify `src/renderer/panels/{VoiceProfile,members}.tsx`; create `src/renderer/panels/Sure.tsx`; test `tests/members-panel.test.tsx`

- [x] What was learned, with a button to forget it; adding a sample; the switch. Removing a voice asks once.

### Task 5: For real

- [x] The measurement again with this code, over a made month of use with a television and another person in it. The packaged app. Documents.

## What came out of it

Twelve people, half Dutch and half English, with this code from the sound to the profile. Each talked to Chute 24 times, in three kinds of rooms, with 5 times a television and 6 times one other person in between.

| | same room | other room | with noise |
|---|---|---|---|
| Moments learned from their own turns, of 96 | 53 | 38 | 5 |
| Learned from the television, of 60, and the other person, of 72 | 0 and 0 | | |
| Accepted, 2 seconds: before / after | 99 / 99% | 83 / 89% | 36 / 43% |
| Refused: before / after | 0 / 0% | 0 / 0% | 28 / 21% |
| Others accepted, also the one who kept talking: before / after | 0 / 0% | 0 / 0% | 0 / 0% |

- **It helps where it was weak,** and less than the first table promised: in a noisy room few moments are good enough to learn from. A sample from that place helps there.
- **In the packaged app,** with a made microphone: two sentences gave two moments, with the switch off none, a television none; a sample from across the room was added; forgetting went back to none. No time was added before a command.
- **About half of the longer sentences teach something.** One with a short word after a pause does not: such a word can be anybody's.
- A voice that slowly becomes another one ended up accepted in 12% of the cases, against 98% when compared with what was learned. That is a made worst case, not something a television does.
- **Not measured:** real use over weeks, colds, children, brothers and sisters.
