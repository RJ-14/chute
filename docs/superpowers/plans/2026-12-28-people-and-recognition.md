# People and Voice Recognition Implementation Plan

**Goal:** Chute knows who is talking, follows only the people the user chose, and gives everybody their own memories, language and voice.

**Architecture:** People live in the database (`main/people`); nothing about a voice is in there. The models run in a process of their own (`main/voice/process.ts`), which turns sound into *pieces* of speech, each with a score for every known voice. One pure class, `shared/voiceTurn.ts`, turns those pieces into decisions: whose turn it is, when it ends, what is cut out. The recorder asks that class; the engine gets only an id, looks it up itself, and applies the table "Somebody else".

**Tech Stack:** TypeScript, Electron utility process, Web Audio, React, Vitest. New package: `onnxruntime-web` (WebAssembly, one thread).

**Spec:** `docs/superpowers/specs/2026-12-27-people-and-voices-design.md`, step 2 of four.

## Global Constraints

- Voice recognition is off until the user turns it on. Off: no process, model, download, name in the caption, or question; the recorder takes the path of today.
- A voice never opens the vault, gives a permission or approves anything.
- Nothing of a voice in the database, logs, statistics, a model or another program.
- Voice profiles are encrypted by the system. Without that, no voice profiles, with the reason.
- Speech clearly from somebody else is never sent to a speech engine, unless Chute listens to everyone. Too short, or in doubt: it may be.
- "Stop" always works, whoever says it.
- Another person is never freer than Sensible; God mode and "always" do not count; "never" does.
- Times: 1.2 s of speech to be sure, 8 s for an answer, 20 s for a short command, 10 minutes before the process stops.
- Extra time after the last word: at most 100 ms.
- The preload imports types only. Texts in plain English, as sentences. The repository is public: no private names in tests.

## Rulings on the design

- **Scores:** accepted from 0.45, somebody else below 0.30, in between is doubt. The design measured 0.43; at 0.45 others get in less than half as often (Dutch 0.55% to about 0.2%) and the right person hardly less. Once another voice was heard in the same turn, one piece needs 0.50, or two pieces 0.43.
- **Pieces:** speech is divided at pauses of 350 ms and after 2 s of speech, the length that was measured. Only whole pieces that are clearly somebody else's are cut out. In doubt they stay: losing the user's words is worse.
- **Where the model comes from:** the maker's own release on GitHub, checked against the hash in the app. The design says Chute's own releases, but publishing one is up to the user. The hash makes the source irrelevant for safety, and the address is one line.
- **"On a leash" for somebody else:** on some points it is stricter than Sensible, on others freer. Another person gets the stricter of the two on every point.
- **A spoken yes** to a question about a permission or an approval keeps working for the owner in the owner's own task, as today. In somebody else's task, or by another voice, it only counts on the screen.
- **Another voice while the owner's task runs** cannot steer it: it would work with the owner's permissions. Only "stop" gets through.
- **When recognition breaks**, everything said counts as in doubt, with a notice. Silently listening to everyone would undo the choice.
- **Not in this step:** learning, samples added later, and separating voices that overlap.

## Review Focus

- The process dies or the model is damaged in the middle of a turn: the words are not lost, the user is asked.
- The microphone closes or the user presses Esc while a score is still on its way: nothing arrives afterwards.
- Someone is removed, or recognition is switched off, during their own task or turn: they become an unknown voice, never the owner.
- An old database without people or owners of memories: all of it is the owner's, and nothing else changes.
- A television talks without a pause while the user is silent: the turn ends, and nothing was sent.

---

### Task 1: People, and whose memory is whose

**Files:** Create `src/shared/people.ts`, `src/main/people/people.ts`; modify `src/main/db/store.ts`, `src/shared/types.ts`, `src/main/mcp/mcpServer.ts`; test `tests/people.test.ts`

**Produces:**
- `interface Member { id: string; name: string; language?: string; ttsProvider?: TtsProviderId; ttsVoice?: string; ttsRate?: number; identity?: { id: string; label: string }; createdAt: number }`, `OWNER = 'owner'`, `UNKNOWN = 'unknown'`
- `interface Asker { id: string; name: string; owner: boolean }`
- `class People { list(): Member[]; save(input): Member[]; remove(id): Member[]; byHand: string | null; choose(id: string | null): void; asker(who?: string): Asker }`. No `who` is the person chosen by hand, else the owner. An id that does not exist is `UNKNOWN`.
- `MemoryItem.of?: string` (`'shared'` or the id of a member; nothing for the owner). `listMemories(limit, whose = OWNER)` gives own and shared, for `UNKNOWN` only shared, for `'all'` everything. `addMemory(content, category, appScope, of?)`, `shareMemory(id, shared)`, `forgetMember(id)`.
- `SessionRecord.askedBy?: string`, the name when it was not the owner.

- [x] Tests: a 0.7.0 database keeps its memories, as the owner's; every scope above; the same text for two people is two memories; other programs get owner and shared only; removing a person takes memories and learned steps along; the owner cannot be removed; an unknown id is never the owner.
- [x] Implement, run, commit.

### Task 2: Somebody else's task

**Files:** Modify `src/shared/ipc.ts` (`SendCommandRequest.who?: string`), `src/shared/permissions.ts`, `src/main/permissions/permissions.ts`, `src/main/rules/ruleBook.ts`, `src/main/engine/orchestrator.ts`, `src/main/engine/learner.ts`, `src/main/identity/{pages,signIn}.ts`, `src/main/automation/service.ts`; test `tests/functional/somebody-else.test.ts`

**Consumes:** `People.asker`. **Produces:**
- `Permissions.guest: () => boolean`; `level()` gives `'guest'` for whoever would be freer than Sensible or on a leash; `atLevel('guest', topic)` is the stricter of the two.
- `queueSteering(text, interrupt, who?)`, `answerQuestion(id, answer, spokenBy?)` with `mayAnswer(question, spokenBy)` in `shared/people.ts`; `AgentQuestion.leave?: true` and `by?: string`.
- `SignInRequest.guest?: boolean`: a yes on the screen each time, "always" does not exist.
- `propose(draft, from)` with `from: 'guest'`: always a card, `Proposal.askedBy?: string`.

- [x] Tests, one for each cell of the table: memories read and saved; login that is always allowed still asks; God mode and Permissive ask as Sensible; an "always" for a folder, app and recipient does not count and a "never" does; "Always" is not offered; an automation becomes a card; the owner's earlier conversation, answers and learned steps are not in what the model gets; a spoken yes does not approve; steering the owner's task is refused; "stop" works.
- [x] Implement, run, commit.

### Task 3: From sound to a voice

**Files:** Create `src/main/voice/fbank.ts`, `src/main/voice/engine.ts`, `src/main/voice/pieces.ts`; test `tests/voice-engine.test.ts`

**Produces:**
- `features(samples: Float32Array): { frames: number; data: Float32Array }`: 80 mel bands as Kaldi makes them (25 ms every 10 ms, Povey window, edges mirrored, mean of each band taken out).
- `interface Models { speech(frame: Float32Array): Promise<number>; print(samples: Float32Array): Promise<Float32Array>; reset(): void }`, `loadModels(dir): Promise<Models>`
- `class Pieces { constructor(models, voices: Record<string, Float32Array[]>); hear(samples): Promise<Update>; finish(): Promise<Update> }`; `interface Piece { n: number; from: number; to: number; open: boolean; spoken: number; scores?: Record<string, number> }` and `interface Update { at: number; pieces: Piece[] }`, in ms. A score at 0.7 s, 1.2 s, 1.7 s and at the end of a piece.

- [x] Tests: features equal to the Kaldi library within 0.01 on a fixed signal; pieces end at a pause and at 2 s; no score below 0.5 s; a voice is a mean of its prints. With `CHUTE_VOICE_MODELS` set: the same print as in the measurements.
- [x] Implement, run, commit.

### Task 4: Whose turn it is

**Files:** Create `src/shared/voiceTurn.ts`; test `tests/voice-turn.test.ts`

**Produces:** `class Turn { constructor(o: { listenTo: 'everyone' | string[]; last?: { who: string; ago: number } }); take(u: Update): void; readonly lastMine: number; readonly spoken: number; end(): { verdict: 'mine' | 'other' | 'doubt' | 'none'; who: string; maybe?: string; cut: Array<[from: number, to: number]> } }` and `sureOf(): string | undefined`, who it is so far.

- [x] Tests: each outcome and each border of the scores; short commands with and without somebody recognized just before; a television before, after and through the user; `lastMine` goes back when a piece turns out to be somebody else's; everyone: known, unknown, two people; Chute's own voice is nobody.
- [x] Implement, run, commit.

### Task 5: The process, the model and the profiles

**Files:** Create `src/main/voice/process.ts`, `src/main/voice/service.ts`, `src/main/voice/profiles.ts`, `src/shared/voice.ts`; modify `src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/index.ts`, `package.json`, `electron-builder.yml`; test `tests/voice-service.test.ts`

**Produces:**
- `class VoiceService { ask(r: VoiceRequest): Promise<VoiceReply>; hear(turn: string, samples: Float32Array): void; state(): VoiceState; setOn(on: boolean): void; stop(): void }`
- `VoiceRequest`: `state`, `getModel`, `examine` (one sample), `save` (a profile), `forget`, `removeAll`, `open`, `finish`, `close`, `own` (Chute's own voice).
- `VoiceState { on: boolean; canKeep: boolean; model: 'none' | 'getting' | 'ready'; percent?: number; problem?: string; profiles: Record<string, { seconds: number; madeAt: number }> }`

- [x] Tests: off means no process and no download; a wrong hash is thrown away; without encryption no profile; files hold no readable print; a crash gives `broken` to open turns; the process stops after 10 minutes and starts again; removing a person removes the file.
- [x] Implement, run, commit.

### Task 6: Recognition in the voice pipeline

**Files:** Create `src/renderer/audio/tap.ts`, `src/renderer/audio/tapWorklet.ts`, `src/renderer/audio/recognizer.ts`, `src/renderer/audio/wav.ts`; modify `src/renderer/audio/voicePipeline.ts`, `src/renderer/hud/useVoiceInput.ts`, `src/renderer/audio/ttsPlayer.ts`, `src/renderer/store/useChuteStore.ts`; test `tests/functional/recognition.test.tsx`

**Produces:** `VoiceCaptureOutcome` gets `'other' | 'doubt'`; `VoiceCaptureResult.who?: string`; store `doubt: { text: string; who: string; until: number } | null` and `settleDoubt(mine: boolean)`.

- [x] Tests with a stand-in for the recognizer: every combination of recognition and filter; other voices are never sent; a turn ends with a television on; parts are cut; doubt runs nothing until the button and lapses after 8 s; "stop" by anyone; talking over Chute by a television resumes where it was, and after two of those the voice is not paused until a second of the right voice; the last text is made again in the language of who it was; broken recognition asks.
- [x] Implement, run, commit.

### Task 7: The screens

**Files:** Create `src/renderer/panels/members.tsx`, `src/renderer/panels/VoiceProfile.tsx`, `src/renderer/hud/DoubtCard.tsx`; modify `HomePanel.tsx`, `subjects.tsx`, `CommandRow.tsx`, `HudApp.tsx`, `AutomationCard.tsx`, `intent.ts`; test `tests/members-panel.test.tsx`

- People on the settings page, with the sentence "Chute listens to [everyone]".
- A page for each person: name, language, voice, what is remembered, identity for sites, chosen by hand, remove.
- Making a profile: what is kept and the tick, six sentences, talking freely with a live meter, whom to listen to.
- "Only listen to me", typed or said, only makes it stricter.

- [x] Tests: the whole flow; every reason to read a sentence again; the tick is needed; nothing is asked while recognition is off; spoken words never widen whom Chute listens to; one click shares a memory.
- [x] Implement, run, commit.

### Task 8: For real

- [x] The measurements of the design again with this code: scores, pieces and turns, with a television before, after and through the user, in Dutch and English. Speed, memory, and the time added after the last word.
- [x] The packaged app with a made microphone: profile, "only me", television, doubt, off.
- [x] README and design brought up to date. All tests, types and packaging. Commit. Nothing pushed.

## What came out of it

Measured on the Mac (M3) with public recordings: 28 readers, half Dutch and half English, known from 30 seconds of one book and tested on another. "Television" is somebody else's voice, narrow and echoing.

| | Dutch | English |
|---|---|---|
| A sentence of 3 seconds: accepted / asked / refused | 41 / 1 / 0 of 42 | 42 / 0 / 0 of 42 |
| One second, with nobody recognized before | 18 / 6 / 0 of 28 (4 were silence) | 22 / 6 / 0 of 28 |
| Television alone, 8 seconds: accepted / asked | 0 / 3 of 28 | 0 / 0 of 28 |
| Television, user, television: accepted / asked | 27 / 1 of 28 | 27 / 1 of 28 |
| Of the user's words cut out there | 2.5% | 0.5% |
| Of the television left in | 42% | 29% |
| Turn over after the last word, television still on | 1.7 s, at most 3.9 | 1.7 s, at most 3.4 |

- **In the packaged app,** with a made microphone: 50 ms extra from the last word to the command. A sentence between a television went to the speech engine as 3.5 to 4.1 of 20 seconds. A television alone sent nothing. Off: no process. Talking over Chute worked; a television paused it twice for less than a second, and then no more.
- **The process** takes 200 to 400 MB while it runs. The app grows by 15 MB, the download is 30 MB.
- **The first 0.7 seconds of speech can score low** (0.2, and 0.8 half a second later). Later measured with a microphone opened anew for 20 sentences: the browser's own processing is not the cause, whole pieces score the same with and without it. So nobody is called somebody else before 1.2 seconds. The process also looks at each last second by itself, which halved the words lost where one voice goes over in another.
- **What is left of a television** in the text is the part right next to the user's words, and what sounds through them. That is for step 4.
- The scores and rules were tuned on these same recordings, so real use will be somewhat worse. **Not measured:** real microphones and rooms, Windows, Linux, children, a cold.
