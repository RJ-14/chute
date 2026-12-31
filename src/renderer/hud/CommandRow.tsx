import React, { useState } from 'react';
import { ArrowUp, GripVertical, Menu, Mic, Square, UserRoundX, VolumeX, X } from 'lucide-react';
import { nameOf } from '../../shared/people';
import { godWords } from '../panels/Permissions';
import { VoiceTranscript } from '../components/VoiceTranscript';
import { PanelKeys } from '../panels/Panel';
import { readLine, useChuteStore, vaultWaits } from '../store/useChuteStore';

interface CommandRowProps {
  input: string;
  setInput: (text: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  toggleVoice: () => void;
  showSteps: boolean;
  onToggleSteps: () => void;
  panelKeys: React.RefObject<PanelKeys>;
  /** What Enter does in the open panel; null when it leaves that to the bar. */
  enterLabel: string | null;
}

/** The one line that is always there: say or type something, see what is happening, stop it. */
export const CommandRow: React.FC<CommandRowProps> = ({ input, setInput, inputRef, toggleVoice, showSteps, onToggleSteps, panelKeys, enterLabel }) => {
  const {
    settings, status, statusMessage, run, shortcuts, isListeningVoice, isSpeaking, voiceTranscript, voiceNotice, pendingQuestion, expandedPanel, automations,
    god, setGodMode, updateState, sendCommand, submit: submitLine, steerSession, interrupt, resumeControl, takeControl, setBackgroundWork, control, stopSpeaking, setExpandedPanel, openAt, updateSettings, installUpdateNow, vault, vaultStep, members, byHand, choosePerson, otherVoice, follow,
  } = useChuteStore();
  const [noting, setNoting] = useState(false);
  const busy = status === 'thinking' || status === 'acting';
  const warned = control === 'warned';
  const userControl = control === 'user-control';
  const background = control === 'background';
  // Then what the user says is a task of their own, which stops the automation.
  const automation = busy && Boolean(run?.automation);
  const voice = isListeningVoice || Boolean(voiceTranscript) || Boolean(voiceNotice);
  const typing = !busy || noting;

  /** What is typed while the vault waits for its password may be that password. */
  const mayBeSecret = (text: string) => {
    if (pendingQuestion?.signIn) {
      setInput('');
      useChuteStore.setState({ notice: { text: 'Answer the question first. What you typed was not sent.' } });
      return true;
    }
    if (!vaultWaits({ expandedPanel, vault, vaultStep }) || (!busy && readLine(text, { settings, shortcuts, automations }).kind !== 'task')) return false;
    setInput('');
    useChuteStore.setState({ notice: { text: 'Close Accounts first to start a task. What you typed was not sent.' } });
    return true;
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = input.trim();
    if (!text || mayBeSecret(text)) return;
    setNoting(false);
    if (!busy && enterLabel) {
      panelKeys.current.enter?.();
      setInput('');
      return;
    }
    setInput('');
    if (busy && !automation) void steerSession(text, false);
    else void submitLine(text);
  };
  const startTask = () => {
    const text = input.trim();
    if (!text || mayBeSecret(text)) return;
    setInput('');
    setExpandedPanel('none');
    void sendCommand(text);
  };
  const hint = !busy && input.trim() ? (enterLabel ?? readLine(input, { settings, shortcuts, automations }).label) : '';

  const step = run?.steps.at(-1);
  // Step 0 only says that Chute knows this task.
  const count = run?.steps.filter((s) => s.step > 0).length ?? 0;

  return (
    <form onSubmit={submit} className="drag-region flex min-h-16 items-center gap-2 py-2 pl-[72px] pr-2">
      {isListeningVoice || (voice && !busy) ? (
        <VoiceTranscript />
      ) : typing ? (
        <span className="no-drag min-w-0 flex-1">
          <input
            ref={inputRef}
            type="text"
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || !e.shiftKey || busy) return;
              e.preventDefault();
              startTask();
            }}
            autoFocus={noting}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-label={busy && !automation ? 'Note for Chute' : 'What should Chute do?'}
            placeholder={busy && !automation ? 'What should Chute do differently?' : expandedPanel !== 'none' ? 'Find something, or say what to do' : 'What should I do?'}
            className={`block w-full bg-transparent ${hint ? 'h-7' : 'h-10'} text-[17px] text-slate-50 placeholder:text-slate-400 focus:outline-none`}
          />
          {hint && (
            <span aria-live="polite" title="Shift+Enter always starts a task" className="block truncate text-[13px] text-slate-400">
              {`Enter: ${hint}`}
            </span>
          )}
          </span>
        ) : (
          <button type="button" onClick={onToggleSteps} aria-expanded={showSteps} title={showSteps ? 'Hide the steps' : 'Show the steps'} className="no-drag min-w-0 flex-1 text-left">
            <span role="status" className="block truncate text-[17px] text-slate-50">
              {settings.verbosity === 'minimal' ? 'Working on it' : settings.verbosity === 'detailed' ? statusMessage : (step?.headline ?? 'Looking at the screen')}
    
        </span>
          <span className="block truncate text-[13px] text-slate-400">
            {[count > 0 && `Step ${count}`, run?.app && `in ${run.app}`, settings.dryRun && 'preview only', god && 'God mode'].filter(Boolean).join(', ') || run?.prompt}
          </span>
        </button>
      )}

      <div className="no-drag flex shrink-0 items-center gap-1">
        {god && (
          <button type="button" className="btn-quiet text-rose-300" title={`Chute asks nothing, ${godWords(god)}. Click to turn it off.`} onClick={() => void setGodMode('off')}>
            God mode
          </button>
        )}
        {byHand && !busy && !voice && (
          <button type="button" className="btn-quiet text-sky-300" title="What you type is theirs. Click to be the owner again." onClick={() => void choosePerson(null)}>
            {`As ${nameOf(members, byHand)}`}
          </button>
        )}
        {settings.dryRun && !busy && !voice && (
          <button type="button" className="btn-quiet text-amber-300" title="Chute only shows what it would do. Click to let it click and type." onClick={() => void updateSettings({ dryRun: false })}>
            Preview only
          </button>
        )}
        {updateState?.status === 'downloaded' && !busy && (
          <button type="button" className="btn-quiet" title={`Restart into version ${updateState.availableVersion ?? ''}`} onClick={() => void installUpdateNow()}>
            Update
          </button>
        )}
        {isSpeaking && (
          <button type="button" className="btn-icon" aria-label="Stop speaking" title="Stop speaking" onClick={stopSpeaking}>
            <VolumeX className="h-5 w-5" />
          </button>
        )}
        {busy && !isListeningVoice && (
          <>
            {noting ? (
              <>
                {input.trim() && !automation && (
                  <button
                    type="button"
                    className="btn-quiet"
                    title="Drop the current step and do this instead"
                    onClick={() => {
                      if (mayBeSecret(input)) return;
                      void steerSession(input, true);
                      setInput('');
                      setNoting(false);
                    }}
                  >
                    Change now
                  </button>
                )}
                <button type="submit" className="btn" disabled={!input.trim()}>
                  {automation ? 'Start' : 'Add'}
                </button>
                <button type="button" className="btn-icon" aria-label="Close note" onClick={() => setNoting(false)}>
                  <X className="h-5 w-5" />
                </button>
              </>
            ) : (
              <button type="button" className="btn-quiet" onClick={() => setNoting(true)}>
                {automation ? 'Do something else' : 'Add a note'}
              </button>
            )}
          </>
        )}
        {otherVoice && <span role="status" className="sr-only">Heard another voice</span>}
        {!pendingQuestion?.signIn && (
          <button
            type="button"
            onClick={toggleVoice}
            aria-label={isListeningVoice ? 'Stop voice input' : follow && !follow.endedAt && follow.source === 'microphone' ? 'Stop writing down or translating' : 'Start voice input'}
            title={isListeningVoice ? 'Done talking' : follow && !follow.endedAt && follow.source === 'microphone' ? 'Stop listening along' : otherVoice ? 'That was somebody Chute does not listen to' : 'Talk. Right-click for how Chute hears you'}
            onContextMenu={(e) => {
              e.preventDefault();
              if (!isListeningVoice) openAt('thinking', ['microphone']);
            }}
            className={isListeningVoice ? 'btn-primary' : 'btn-icon'}
          >
            {isListeningVoice ? 'Send now' : otherVoice ? <UserRoundX aria-hidden="true" className="h-5 w-5 text-amber-300" /> : <Mic className="h-5 w-5" />}
          </button>
        )}
        {warned && (
          <>
            <span role="status" className="text-[13px] text-amber-200">I’m working — leave me alone, or take back control.</span>
            <button type="button" className="btn-primary" title="Pause anything that would fight you for the mouse and keyboard" onClick={() => void takeControl()}>
              Take back control
            </button>
          </>
        )}
        {control === 'controlling' && busy && (
          <button type="button" className="btn" title="Pause anything that would fight you for the mouse and keyboard" onClick={() => void takeControl()}>
            Take back control
          </button>
        )}
        {background && (
          <>
            <span role="status" className="text-[13px] text-slate-300">You have control — Chute works in the background only.</span>
            <button type="button" className="btn-primary" title="Chute will take the mouse and keyboard again" onClick={() => void resumeControl()}>
              Give Chute back control
            </button>
            <button type="button" className="btn" title="Stop background work too; Chute waits for control back" onClick={() => void setBackgroundWork(false)}>
              Stop background work
            </button>
          </>
        )}
        {busy && (
          <button type="button" className="btn" onClick={() => void interrupt()}>
            <Square className="h-3.5 w-3.5 fill-current" /> Stop
          </button>
        )}
        {(status === 'paused' || userControl) && (
          <>
            <span role="status" className="text-[13px] text-slate-300">
              {settings.backgroundWork === 'never'
                ? 'You have control — Chute is paused and will not work in the background.'
                : 'You have control — Chute paused anything that would interfere. Should it keep working in the background on things that won’t interfere with you?'}
            </span>
            <button type="button" className="btn-primary" title="Chute will take the mouse and keyboard again" onClick={() => void resumeControl()}>
              Give Chute back control
            </button>
            {settings.backgroundWork !== 'never' && (
              <>
                <button type="button" className="btn" title="Chute keeps thinking, fetching and reading, but never touches mouse, keyboard or windows" onClick={() => void setBackgroundWork(true)}>
                  Work in background
                </button>
                <button type="button" className="btn" title="Chute does nothing until you give control back" onClick={() => void setBackgroundWork(false)}>
                  Not now
                </button>
              </>
            )}
            <button type="button" className="btn" onClick={() => void interrupt()}>
              <Square className="h-3.5 w-3.5 fill-current" /> Stop
            </button>
          </>
        )}
        {!busy && !voice && input.trim() && (
          <button type="submit" className="btn-primary px-2.5" aria-label="Send command" title="Send">
            <ArrowUp className="h-5 w-5" />
          </button>
        )}
        {!busy && !isListeningVoice && (
          <button
            type="button"
            className="btn-icon"
            aria-label={expandedPanel === 'none' ? 'Open what Chute can do and may do' : 'Close panel'}
            aria-expanded={expandedPanel !== 'none'}
            title={expandedPanel === 'none' ? 'What Chute can do and may do' : 'Close'}
            onClick={() => setExpandedPanel(expandedPanel === 'none' ? 'home' : 'none')}
          >
            {expandedPanel === 'none' ? <Menu className="h-5 w-5" /> : <X className="h-5 w-5" />}
          </button>
        )}
      </div>
      {/* Part of the drag region: the window moves, so there is nothing to click. */}
      <span title="Drag to move" className="grid h-9 w-5 shrink-0 place-content-center text-slate-600">
        <GripVertical aria-hidden="true" className="h-5 w-5" />
      </span>
    </form>
  );
};
