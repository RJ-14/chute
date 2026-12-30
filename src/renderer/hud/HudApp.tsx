import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CHECK_FIRST } from '../../shared/automation';
import { ChuteOrb } from '../components/ChuteOrb';
import { QuestionCard } from '../components/QuestionCard';
import { Panel, PanelKeys } from '../panels/Panel';
import { useChuteStore } from '../store/useChuteStore';
import { CommandRow } from './CommandRow';
import { RunCard } from './RunCard';
import { AskLater, useAskLater } from './AskLater';
import { AutomationCard } from './AutomationCard';
import { DoubtCard } from './DoubtCard';
import { EventCard, firstCard } from './EventCard';
import { FollowCard } from './FollowCard';
import { stopFollowing } from './following';
import { NoticeCard } from './NoticeCard';
import { SignInCard } from './SignInCard';
import { Tour } from './Tour';
import { useVoiceInput } from './useVoiceInput';

/** Room around the bar for its shadow, as in styles.css; the orb's place in the window depends on it (see hudWindow.ts). */
const MARGIN = 20 * (15 / 13);

/**
 * One window, two shapes. The orb never leaves its spot at the start of the input row: as a bar, a surface
 * unrolls from behind it, down from the top of the screen or up from the bottom; as an orb, that surface has rolled up and the window itself flies to the corner.
 */
export const HudApp: React.FC = () => {
  const {
    settings, status, pendingQuestion, isListeningVoice, expandedPanel, morph, run, notice, cards: said, proposals,
    hydrate, setHudLevel, setExpandedPanel, answerQuestion, interrupt,
    applyStreamEvent, applyLocalModelProgress, applyUpdateStatus, applySettings, applyAutomations, applyVault, applyGod, applyNetwork, god, applyPeople, applyVoices, applyWake, applyListening, doubt, offered, wake, wakeStatus, follow,
  } = useChuteStore();
  const [input, setInput] = useState('');
  const [showSteps, setShowSteps] = useState(false);
  const { toggleVoice, cancelVoice } = useVoiceInput();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const cameFromOrb = useRef(false);
  const panelKeys = useRef<PanelKeys>({});
  const [enterLabel, setEnterLabel] = useState<string | null>(null);

  const following = Boolean(follow && !follow.endedAt);
  const isOrb = morph === 'orb' || morph === 'opening';
  const busy = status === 'thinking' || status === 'acting';
  const edge = settings.barPosition?.edge ?? 'top';
  const event = firstCard(said);
  const proposal = proposals[0];
  const needsRoom = Boolean(pendingQuestion || event || proposal || doubt);
  const later = useAskLater(Boolean(input.trim()) || isListeningVoice);

  useEffect(() => {
    void hydrate();
    const off = [
      window.chute?.onSessionEvent(applyStreamEvent),
      window.chute?.onLocalModelProgress(applyLocalModelProgress),
      window.chute?.onUpdateStatus?.(applyUpdateStatus),
      window.chute?.onAutomationsChanged?.(applyAutomations),
      window.chute?.onVaultChanged?.(applyVault),
      window.chute?.onGodMode?.(applyGod),
      window.chute?.onNetworkChanged?.(applyNetwork),
      window.chute?.onExtensionChanged?.((extension) => useChuteStore.setState({ extension })),
      window.chute?.onPeopleChanged?.(applyPeople),
      window.chute?.onVoicesChanged?.(applyVoices),
      window.chute?.onWakeChanged?.(applyWake),
      window.chute?.onListening?.(applyListening),
      window.chute?.onSettingsUpdated?.((s) => {
        applySettings(s);
        // Opened with the shortcut or from the menu: ready to type.
        setTimeout(() => {
          // Not away from something being written, and never away from a password.
          if (!document.querySelector('[data-secret]') && !document.activeElement?.matches('.chute-panel input, .chute-panel textarea')) inputRef.current?.focus();
        }, 50);
      }),
    ];
    return () => off.forEach((fn) => fn?.());
  }, [hydrate, applyStreamEvent, applyLocalModelProgress, applyUpdateStatus, applySettings, applyAutomations, applyVault, applyGod, applyNetwork, applyPeople, applyVoices, applyWake, applyListening]);

  // Heard after waking up, but without the waking words: only the user knows whether it was meant for Chute.
  useEffect(() => {
    if (offered === null) return;
    useChuteStore.setState({ offered: null });
    // Never over something being typed, and not where an answer or a password is expected.
    if (input || busy || pendingQuestion || expandedPanel !== 'none') return;
    setInput(offered);
    useChuteStore.setState({ notice: { text: 'Was that for me? Press Enter to start.', choices: [{ label: 'No', go: () => { setInput(''); useChuteStore.setState({ notice: null }); } }] } });
  }, [offered, input, busy, pendingQuestion, expandedPanel]);

  // The window follows the height of the bar: at once when it grows, a moment later when it shrinks.
  useEffect(() => {
    const el = surfaceRef.current;
    if (isOrb || !el || !window.chute) return undefined;
    let height = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => {
      const next = Math.round(el.getBoundingClientRect().height + 2 * MARGIN);
      clearTimeout(timer);
      if (next === height) return;
      const apply = () => {
        height = next;
        void window.chute?.resizeHud(next);
      };
      if (next > height) apply();
      else timer = setTimeout(apply, 140);
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [isOrb]);

  // Only a page can see the battery, and only some computers have one.
  useEffect(() => {
    const ask = (navigator as { getBattery?: () => Promise<EventTarget & { level: number }> }).getBattery;
    if (!ask || !window.chute?.reportBattery) return undefined;
    let stop: (() => void) | undefined;
    let gone = false;
    void ask.call(navigator).then((battery) => {
      if (gone) return;
      const tell = () => window.chute?.reportBattery(Math.round(battery.level * 100));
      tell();
      battery.addEventListener('levelchange', tell);
      stop = () => battery.removeEventListener('levelchange', tell);
    }, () => {});
    return () => {
      gone = true;
      stop?.();
    };
  }, []);

  // A question needs room and an answer, so the orb unrolls for it and rolls up again afterwards.
  useEffect(() => {
    if (needsRoom && settings.hudLevel === 'edge-pill') {
      cameFromOrb.current = true;
      void setHudLevel('full');
    } else if (!needsRoom && cameFromOrb.current) {
      cameFromOrb.current = false;
      // After a task the bar stays for its result.
      if (busy || !run?.outcome) void setHudLevel('edge-pill');
    }
  }, [needsRoom, settings.hudLevel, busy, run, setHudLevel]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isListeningVoice) cancelVoice();
      else if (following && !busy) stopFollowing();
      else if (busy) void interrupt();
      else if (pendingQuestion || expandedPanel === 'none') return;
      else if (input) setInput('');
      else if (!panelKeys.current.back?.()) setExpandedPanel('none');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, following, input, isListeningVoice, pendingQuestion, expandedPanel, interrupt, cancelVoice, setExpandedPanel]);

  const edit = useCallback(
    (prompt: string) => {
      setInput(prompt);
      setExpandedPanel('none');
      setTimeout(() => inputRef.current?.focus(), 40);
    },
    [setExpandedPanel],
  );

  // Keyed, so the input keeps its text and focus when the bar is dragged to the other half of the screen.
  const row = (
    <CommandRow
      key="row"
      input={input}
      setInput={setInput}
      inputRef={inputRef}
      toggleVoice={toggleVoice}
      showSteps={showSteps}
      onToggleSteps={() => setShowSteps((on) => !on)}
      panelKeys={panelKeys}
      enterLabel={enterLabel}
    />
  );
  const cards = (
    <div key="cards" className="chute-cards">
      <DoubtCard />
      <FollowCard />
      {event && <EventCard key={event.id} card={event} more={said.length - 1} onVoice={toggleVoice} listening={isListeningVoice} />}
      {proposal && !event && <AutomationCard key={proposal.id} proposal={proposal} />}
      {notice && !busy && !proposal && <NoticeCard {...notice} />}
      {settings.tour !== 'done' && !busy && !needsRoom && !later && <Tour edge={edge} />}
      {expandedPanel !== 'none' && <Panel filter={input} setFilter={setInput} inputRef={inputRef} onEdit={edit} keys={panelKeys} onEnterLabel={setEnterLabel} />}
      {pendingQuestion && (pendingQuestion.signIn ? <SignInCard key={pendingQuestion.id} question={pendingQuestion} onAnswer={answerQuestion} /> : <QuestionCard key={pendingQuestion.id} question={pendingQuestion} onAnswer={answerQuestion} onVoice={toggleVoice} listening={isListeningVoice} />)}
      {expandedPanel === 'none' && !pendingQuestion && run && !(proposal && run.outcome?.text === CHECK_FIRST) && <RunCard showSteps={showSteps} asking={later === 'act'} />}
      {later && <AskLater what={later} />}
    </div>
  );

  return (
    <div className="chute-stage" data-morph={morph} data-edge={edge}>
      {!isOrb && (
        <div className="chute-shadow">
          <div ref={surfaceRef} className="chute-surface">
            {edge === 'top' ? [row, cards] : [cards, row]}
          </div>
        </div>
      )}
      <div className="chute-orb-spot">
        <ChuteOrb
          status={status}
          style={settings.orbStyle || 'chute-pilot'}
          isListeningVoice={isListeningVoice || following}
          hasQuestion={Boolean(pendingQuestion)}
          dryRun={settings.dryRun}
          god={Boolean(god)}
          waitsFor={wakeStatus === 'waiting' ? wake.phrase?.say : undefined}
          hint={isOrb ? 'Open Chute' : 'Shrink to the orb'}
          onClick={() => void setHudLevel(settings.hudLevel === 'edge-pill' ? 'full' : 'edge-pill')}
        />
      </div>
    </div>
  );
};
