import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { readLine, useChuteStore, vaultWaits } from '../store/useChuteStore';
import { Descent, follow } from './Descent';
import { findSetting, Hit, HomePanel } from './HomePanel';
import { useSubject } from './subjects';
import { VaultGate } from './VaultGate';

/** What Enter and Escape mean while the panel is open; the bar asks here. */
export interface PanelKeys {
  enter?: () => void;
  /** One step up. False at the top. */
  back?: () => boolean;
}

interface PanelProps {
  /** What is typed in the bar: it filters here, too. */
  filter: string;
  setFilter: (text: string) => void;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onEdit: (prompt: string) => void;
  keys: React.RefObject<PanelKeys>;
  onEnterLabel: (label: string | null) => void;
}

/** Below the bar: the settings as sentences, or one subject to go down into. The bar stays the only input. */
export const Panel: React.FC<PanelProps> = ({ filter, setFilter, inputRef, onEdit, keys, onEnterLabel }) => {
  const s = useChuteStore();
  const { expandedPanel: panel, setHeight, openAt } = s;
  const shut = vaultWaits(s);
  const subject = useSubject(panel, onEdit);
  const { title, empty } = subject;
  const stops = shut ? [] : subject.stops;
  const [phrase, setPhrase] = useState<string>();
  const root = useRef<HTMLDivElement | null>(null);
  const isHome = panel === 'home';
  // While a task runs, the bar takes notes for it.
  const text = s.status === 'thinking' || s.status === 'acting' ? '' : filter.trim();

  const hits = isHome && text && readLine(text, s).kind === 'task' ? findSetting(text) : null;
  const view = follow(stops, s.heights[panel] ?? [], isHome ? '' : text);

  const go = (path: string[]) => {
    setHeight(panel, path);
    setFilter('');
  };
  const openHit = (hit: Hit) => {
    setFilter('');
    if (typeof hit.to === 'string') setPhrase(hit.to);
    else openAt(hit.to[0], hit.to.slice(1));
  };

  const here = view.path.map((p) => p.id);
  const match = !text || isHome ? undefined : view.jumped ? view.path.at(-1) : view.items[0];
  const enter: { label: string; run: () => void } | undefined = hits?.length
    ? { label: `go to ${hits[0].title}`, run: () => openHit(hits[0]) }
    : match && { label: `open ${match.title}`, run: () => (view.jumped ? go(here) : match.onOpen ? match.onOpen() : go([...here, match.id])) };
  const back = () => {
    if (isHome || here.length === 0) return false;
    go(here.slice(0, -1));
    return true;
  };
  const label = enter?.label ?? null;
  useLayoutEffect(() => onEnterLabel(label), [label, onEnterLabel]);
  // Refreshed on every render, so they never act on an old view.
  useLayoutEffect(() => {
    keys.current = { enter: enter?.run, back };
  });
  useEffect(
    () => () => {
      keys.current = {};
      onEnterLabel(null);
    },
    [keys, onEnterLabel],
  );

  // Nothing of the accounts belongs in a picture of the screen, not even what is typed to open them.
  useEffect(() => {
    if (panel !== 'accounts') return undefined;
    window.chute?.vaultOnScreen?.(true);
    return () => window.chute?.vaultOnScreen?.(false);
  }, [panel]);

  // Opened with a button: the arrows and typing should work at once.
  useEffect(() => {
    const at = document.activeElement;
    if (!root.current?.contains(at) && !at?.matches('input, textarea') && !shut) inputRef.current?.focus();
  }, [panel, inputRef, shut]);

  const onKey = useRef<(e: KeyboardEvent) => void>(undefined);
  useLayoutEffect(() => {
    onKey.current = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      const target = e.target as HTMLElement;
      const bar = target === inputRef.current;
      const item = target.closest?.<HTMLElement>('[data-stop], .phrase') ?? null;
      const ground = target === document.body || target.classList?.contains('descent-body');
      if (!bar && !item && !ground) return;
      const all = [...(root.current?.querySelectorAll<HTMLElement>('[data-stop], .phrase') ?? [])];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (all.length === 0) return;
        const at = item ? all.indexOf(item) : -1;
        const next = e.key === 'ArrowDown' ? Math.min(at + 1, all.length - 1) : at - 1;
        if (next >= 0) all[next].focus();
        else inputRef.current?.focus();
        e.preventDefault();
      } else if (e.key === 'ArrowRight' && item?.dataset.stop !== undefined) {
        e.preventDefault();
        item.click();
      } else if (e.key === 'ArrowLeft' && !(bar && filter) && !isHome) {
        e.preventDefault();
        if (!back()) openAt('home');
      } else if (!bar && e.key.length === 1 && e.key !== ' ' && !root.current?.querySelector('[data-secret]')) {
        // Typing always goes to the bar, unless it may be a password.
        inputRef.current?.focus();
      }
    };
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => onKey.current?.(e);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div
      ref={root}
      className="chute-panel no-drag h-[440px] overflow-hidden"
      // Using what the text led to means staying there.
      onPointerDownCapture={() => view.jumped && go(here)}
    >
      {isHome ? (
        <div className="h-full overflow-y-auto">
          <HomePanel key={hits ? 'found' : (phrase ?? 'all')} hits={hits} onHit={openHit} openPhrase={phrase} />
        </div>
      ) : shut ? (
        <VaultGate onHome={() => openAt('home')} />
      ) : (
        <Descent key={panel} title={title} stops={stops} view={view} empty={empty} onGo={go} onHome={() => openAt('home')} />
      )}
    </div>
  );
};
