# Microphone Filters Implementation Plan

**Goal:** A choice of how Chute hears the microphone: nothing at all, as today, or one of a set of filters, also the user's own.

**Architecture:** `shared/micFilters.ts` holds the filters as plain numbers. `renderer/audio/filter/micDsp.ts` turns those numbers into sound processing, without knowing about browsers, so the same code runs in tests and on recordings. An AudioWorklet runs it live. `renderer/audio/microphone.ts` is the only place that opens a microphone, and everything that listens uses it.

**Tech Stack:** TypeScript, Web Audio, React, Vitest. No new packages.

**Spec:** `docs/superpowers/specs/2026-12-27-people-and-voices-design.md`, section "Microphone filters" (step 1 of four).

## Global Constraints

- Filters, in order: No processing, Standard, Clear voice, Close by, Noisy room, Soft voice, Whole room, then the user's own. Start: Standard.
- "No processing" is nothing at all: also no echo removal, noise removal or volume by the system.
- "Standard" is exactly the path of today: no worklet, no extra context.
- The choice is remembered for each microphone.
- No download, no internet, no new package. The recording of "Hear the difference" is not kept.
- Nothing in the preload but `import type`. Texts in plain English, as sentences.
- The repository is public: no private names in tests.

## Rulings on the design

- **Own filters replace the browser's automatic volume** with a slower one of our own: the browser turns a television up between two sentences. Echo and noise removal by the browser stay on, unless the filter turns them off.
- **Interrupting Chute** is decided on the sound before our own filter. What Chute has learned about how loud its own voice comes back would be wrong after a gate. What is recorded, and the end of a turn, go by the sound after the filter, so a television that is turned down no longer keeps a turn open.
- **"Next to the microphone icon"** becomes: a right click on the icon opens the choice, and the settings page has it as a sentence. The bar has no room for a list that unfolds.
- **When a filter cannot start**, Chute listens without it and says so. Not hearing the user is worse than a worse sound.

## Review Focus

- The worklet does not load in the packaged app: it goes on without the filter, with a notice.
- The microphone changes between two turns (headset in or out): the choice of that microphone counts.
- Stopping while the microphone is still opening: closed, with its context.
- A filter that was removed while it was chosen: Standard.
- Damaged or missing settings from an older version: Standard, and numbers outside their range are brought back in.

---

### Task 1: The filters as numbers

**Files:** Create `src/shared/micFilters.ts`; modify `src/shared/types.ts`, `src/main/db/store.ts`, `src/renderer/store/useChuteStore.ts` (defaults); test `tests/mic-filters.test.ts`

**Produces:**
- `interface FilterShape { echo: boolean; rumble: number; clarity: number; hiss: number; background: number; noise: number; evenness: number; volume: number }` (rumble 0 to 200 Hz, volume -6 to 18 dB, the rest 0 to 1)
- `interface MicFilter { id: string; name: string; note: string; shape: FilterShape | 'none' | 'standard' }`, `BUILT_IN: MicFilter[]`, `interface OwnFilter { id: string; name: string; shape: FilterShape }`
- `type MicSettings = Pick<AppSettings, 'micFilter' | 'micFilters' | 'ownFilters'>` with `micFilter: string`, `micFilters: Record<string, string>`, `ownFilters: OwnFilter[]`
- `filterFor(s: MicSettings, microphone?: string): MicFilter`, `chooseFilter(s: MicSettings, id: string, microphone?: string): Partial<MicSettings>`, `tidyShape(raw: unknown): FilterShape`, `startOf(filter: MicFilter): FilterShape`

- [x] Tests: the seven in order; an unknown microphone gets `micFilter`; a chosen one is remembered for that microphone only; a removed or damaged filter gives Standard; numbers out of range are brought back.
- [x] Implement, run, commit.

### Task 2: The sound processing

**Files:** Create `src/renderer/audio/filter/micDsp.ts`; test `tests/mic-dsp.test.ts`

**Produces:** `class MicDsp { constructor(rate: number, shape: FilterShape, voice?: number); shape: FilterShape; readonly voice: number; process(input: Float32Array, output: Float32Array): void }`. `voice` is how loud the user was, in dB, for the next time.

In this order: low cut, noise removal by spectrum, gate with 10 ms ahead, clarity, hiss, evening out, volume, limiter. Not more than 50 ms late.

- [x] Tests with made sound at 48 kHz: 50 Hz at least 12 dB softer with a low cut of 120, 1 kHz within 1.5 dB; with "Close by" speech-like bursts at -20 dB pass and what is 20 dB softer comes out at least 15 dB softer still; steady noise at least 10 dB softer at full noise removal while bursts stay within 3 dB; a voice at -45 dB and one at -15 dB end within 6 dB of each other with "Soft voice"; never louder than 1; silence stays silence and nothing becomes NaN; the same result in pieces of 128 and of 1000.
- [x] Implement, run, commit.

### Task 3: One place that opens the microphone

**Files:** Create `src/renderer/audio/filter/micWorklet.ts`, `src/renderer/audio/microphone.ts`; modify `src/renderer/audio/voicePipeline.ts`, `src/renderer/hud/useVoiceInput.ts`; test `tests/functional/microphone.test.ts`, existing voice tests

**Produces:** `interface Microphone { raw: MediaStream; stream: MediaStream; filter: MicFilter; failed: boolean; close(): void }`, `openMicrophone(settings: MicSettings, only?: MicFilter): Promise<Microphone>`, `microphoneName(): Promise<string | undefined>`

- [x] Tests: Standard asks for what is asked today and makes no context; "No processing" asks for all three off; a filter of our own asks for no automatic volume and records the filtered stream; a worklet that fails gives the unfiltered stream and `failed`; closing while opening leaves nothing open; the monitor listens to `raw`, the recorder to `stream`.
- [x] Implement, run all voice tests, commit.

### Task 4: Choosing and hearing it

**Files:** Create `src/renderer/panels/MicFilterPanel.tsx`; modify `src/renderer/panels/subjects.tsx`, `src/renderer/panels/HomePanel.tsx`, `src/renderer/hud/CommandRow.tsx`, `src/renderer/intent.ts`; test `tests/mic-filter-panel.test.tsx`

- A stop "How Chute hears you" under "Thinking and voice", with: "Chute hears you through [Standard]." and which microphone that is for; the sliders of an own filter, with name, copy and remove; "Hear the difference".
- [x] Tests: choosing saves for this microphone; "Make my own" starts as a copy; sliders save; removing goes back to Standard; recording five seconds gives two players and lets go of the microphone and the recordings; right click on the microphone icon opens it; "microphone" and "microfoon" find it.
- [x] Implement, run, commit.

### Task 5: Measuring

- [x] Run `MicDsp` on the public Dutch and English recordings with television, fan noise and soft speech: what is left of each, and whether the voice stays the same person.
- [x] With a speech engine on this computer: the share of wrong words for each filter in the room it is for, against Standard. Needs a download, so the user is asked first. A filter that makes words worse there is changed or left out.

### Task 6: In the app

- [x] Types, all tests, build. Package, and check in the packaged app that the worklet loads and each filter records.
- [x] README: one line on the filters.

## Measured on 2026-12-27

16 readers, Dutch and English, with the worklet as it is in the build. "Below" is how much softer the room is than the user once they stop talking.

| Situation | Filter | Without | With |
|---|---|---|---|
| Television 15 dB softer than the user | Close by | 15 dB below | 45 dB below |
| Television 10 dB softer | Close by | 10 dB below | 15 dB below |
| Fan 10 dB softer | Noisy room | 11 dB below | 37 dB below |
| Talking at -52 dB | Soft voice | -52 dB | -21 dB |

- In a quiet room no filter turned down more than 3% of the speech of any reader; when talking very softly, 4%.
- "Close by" needs the user to be clearly louder than the television, as expected of something that goes by loudness.
- "Noisy room" changes the voice the most, and was changed after counting words, below.
- 0.5% of a processor core, 20 to 41 ms late, 3 to 13 ms to start.
- In the packaged app on the Mac, with a recording as the microphone, all seven filters recorded and played back. Not tried: a real microphone, Windows, Linux.

### Wrong words, 2026-12-28

22 clips, 545 words, 12 Dutch and 10 English readers, recorded in real time through the browser's own microphone path and written out by Whisper large-v3-turbo. Mostly old Dutch books, so the numbers are high; only the differences count.

| Room | No processing | Standard | Clear voice | Close by | Noisy room | Soft voice | Whole room |
|---|---|---|---|---|---|---|---|
| Quiet | 6.6% | 7.0% | 7.2% | 7.0% | 6.8% | 7.2% | 7.0% |
| Television 15 dB softer | 10.1% | 11.0% | 10.5% | **8.3%** | 10.1% | 14.3% | 11.9% |
| Television 10 dB softer | 9.0% | 17.1% | 13.2% | **12.5%** | 13.2% | 17.4% | 17.4% |
| Fan 10 dB softer | 7.7% | 8.6% | 9.0% | 9.5% | **9.2%** | 8.4% | 8.6% |
| Fan 3 dB softer | 12.1% | 12.8% | | | **14.9%** | | |
| Talking at -52 dB | 6.4% | 7.0% | 7.5% | 7.0% | 6.6% | **6.8%** | 6.8% |

Bold: the filter that is meant for that room, as it was first built. Then changed:

- **Noise was taken out twice**, by the browser and by us. Now only one of them does it. "Noisy room", also without its gate and evening out: 14.9% became 11.0% with the loud fan, against 12.8% for Standard (difference with Standard between 0.3 and 3.8 points).
- **"Close by" without noise removal and evening out:** 12.5% became 10.1% with the television 10 dB softer, against 17.1% for Standard (between 0.6 and 14.7 points). Not counted again with the softer television.
- **The bare microphone did well everywhere.** The automatic volume of the browser turns a television up between sentences, which is what makes Standard weak there. It stays the start, because these recordings have no echo of Chute's own voice in them.
- "Soft voice" and "Whole room" make a television worse, as they lift what is soft. They are not meant for that. "Whole room" was not tried with several people.
