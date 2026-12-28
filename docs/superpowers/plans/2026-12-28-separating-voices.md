# Separating Voices Implementation Plan

**Goal:** When others talk through somebody Chute listens to, take that one voice out, so that it is recognized and its words are understood.

**Architecture:** The process that recognizes voices also separates them, with a model that gets three seconds of the voice to keep. The page decides when (`renderer/audio/recognizer.ts`), because it knows who is talking; the process does it, on the sound it still has, from the beginning of the turn. What comes out goes through the same pieces and the same `Turn` as the microphone itself, so there are two answers to "who said what": one for the room and one for the voice taken out of it. One pure function, `both`, makes one answer of them.

**Tech Stack:** TypeScript, React, Vitest. New package: `onnxruntime-node` (the model runs on the processor itself; as WebAssembly it takes longer than the sound lasts).

**Spec:** `docs/superpowers/specs/2026-12-27-people-and-voices-design.md`, step 4 of four.

## Global Constraints

- A choice of its own, off until turned on, and only while voices are recognized. 78 MB, from the makers, checked against a hash in the app.
- Off: no native part is loaded and nothing is kept of the sound for it.
- Only for speech with others in it. A turn of one voice is what it was, to the last byte.
- It starts at once when others were heard in the last minute, else with the first sign of another voice, and works while the person talks.
- Extra time after the last word at most 300 ms. What is not ready by then is not used: Chute takes the version with the others cut out.
- Separating alone proves nothing: what comes out has to be recognized too, with the stricter score.
- Where the native part does not run, everything else works, and the settings say so.

## Measured first, and decided from it

Wrong words by a speech engine (Whisper large-v3-turbo), 22 sentences in Dutch and English with a television through all of it:

| Television | as it is | separated | separated, with 10% of the original |
|---|---|---|---|
| none | 7.9% | 7.9% | |
| 10 dB softer | 8.4% | 8.3% | 7.9% |
| 5 dB softer | 23.7% | 9.7% | **8.4%** |
| as loud | 55.8% | see below | |

- **A tenth of the original stays in it:** it covers what separating damages.
- **The microphone filter is not used on what was separated.** The design wanted it. The separator takes noise out itself, and each extra step costs words.

## Rulings on the design

- **One voice at a time.** With more people chosen, it takes out the one the turn sounds like most, or who was recognized last. Each voice more would cost half a processor core.
- **With "everyone" it never runs:** then there is nobody to take the voice out of.
- **Nothing is learned** from a turn that was separated.
- **Intel Macs** cannot use it: the native part is not made for them any more.

## Review Focus

- The turn ends, or Esc is pressed, while the separator is still behind.
- The separator fails or the package cannot load on this computer.
- Speech of the user that the room version calls somebody else, in the middle of a turn: the turn may not end.
- What leaks through from a television alone sounds a bit like the user.
- Somebody without a kept recording, or removed during their turn.

---

### Task 1: The separator

**Files:** Create `src/main/voice/separate.ts`, `src/main/voice/lone.ts`; test `tests/voice-separate.test.ts`

**Produces:** `class Separated { push(sound); end() }`: as much sound out as in; `loadSeparator(dir)`; `class Lone { constructor(o: { step, pieces, from, tell }); hear(sound); finish(): Promise<Update>; sound(parts): Float32Array }`, which works through what it is behind on in lumps of a quarter of a second and speaks in ms of the turn.

- [ ] Tests with a step that changes nothing: the same sound comes out, in any lumps, also for less than one frame; the times fit those of the turn; a tenth of the original is in it; finishing waits for what is left.

### Task 2: One answer from two

**Files:** Modify `src/shared/voiceTurn.ts`; test `tests/voice-turn.test.ts`

**Produces:** `Turn` option `strict`; `Turn.unclear: boolean`, others are in it or it is not sure; `Turn.likely: string | undefined`; `both(room: TurnEnd, lone?: TurnEnd): TurnEnd & { lone: boolean }`.

- [ ] Tests: every pair of outcomes.

### Task 3: Process, service and settings

**Files:** Modify `src/main/voice/{process,service,profiles,model}.ts`, `src/shared/{voice,types,ipc}.ts`, `src/main/index.ts`, `electron-builder.yml`

**Produces:** requests `getSeparator`, `separate { turn, member, from }`, `finishSeparated { turn }`, `separated { turn, parts }`; `VoiceHeard.separated?: Update`; `VoiceState.separator: 'cannot' | 'none' | 'getting' | 'ready'`; the setting `voiceSeparation: boolean`.

- [ ] Tests: off loads and keeps nothing; without the package the rest works; a wrong hash; a sample of three seconds from the kept sentences.

### Task 4: In the pipeline

**Files:** Modify `src/renderer/audio/{recognizer,voicePipeline}.ts`, `src/renderer/hud/useVoiceInput.ts`; test `tests/functional/recognition.test.tsx`

- [ ] Tests: a television through my sentence; one before and after it; a separator that is too slow, that fails, that says it is not me; no use of it for one voice or for everyone; Esc.

### Task 5: The screen, and for real

- [ ] The switch with its download on "Recognizing voices". The scenes measured with this code, time and processor use in the packaged app, documents.
