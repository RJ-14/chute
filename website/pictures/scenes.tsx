/** What `pnpm pictures` photographs: the app's own components, with made-up data. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/renderer/styles.css';
import './scenes.css';
import { ChuteOrb } from '../../src/renderer/components/ChuteOrb';
import { HudApp } from '../../src/renderer/hud/HudApp';
import { OverlayApp } from '../../src/renderer/overlay/OverlayApp';
import { useChuteStore } from '../../src/renderer/store/useChuteStore';
import type { OverlayState } from '../../src/shared/types';

type Store = ReturnType<typeof useChuteStore.getState>;

const Sky: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="sky">
    <i className="cloud" style={{ left: '-10%', top: '58%', width: 480, height: 150, filter: 'blur(36px)', opacity: 0.28 }} />
    <i className="cloud" style={{ left: '70%', top: '6%', width: 460, height: 140, filter: 'blur(36px)', opacity: 0.22 }} />
    {children}
  </div>
);
const App: React.FC<{ top: number; height: number }> = ({ top, height }) => (
  <div className="app" style={{ top, height }}>
    <HudApp />
  </div>
);

const app = (patch: Partial<Store>) => useChuteStore.setState((s) => ({ settings: { ...s.settings, dryRun: false }, ...patch }));
const overlay = (state: OverlayState) => {
  (window as unknown as { chute: object }).chute = {
    onOverlayUpdate: (tell: (s: OverlayState) => void) => {
      tell(state);
      return () => {};
    },
  };
};

const SCENES: Record<string, () => React.ReactNode> = {
  hero: () => {
    app({});
    return (
      <Sky>
        <div className="big-orb"><ChuteOrb status="idle" preview /></div>
        <h1 style={{ top: 208 }}>Tell your computer<br />what to do.</h1>
        <App top={356} height={130} />
      </Sky>
    );
  },
  result: () => {
    app({
      run: {
        prompt: 'Put the total of the invoice in my sheet and tell Sam',
        steps: [
          { step: 1, headline: 'Open the invoice', actions: [] },
          { step: 2, headline: 'Copy the total', actions: [] },
        ],
        outcome: {
          ok: true, text: 'The total is € 118.00. It is in your sheet, and Sam knows.', sessionId: 's', undoable: ['a', 'b'], dryRun: false, actionsCount: 6,
          changes: [
            { id: 'a', text: 'typed in Budget', undoable: true },
            { id: 'b', text: 'saved invoice-118.pdf', undoable: true },
            { id: 'c', text: 'sent a message to Sam', undoable: false },
          ],
        },
      },
    });
    return <Sky><App top={10} height={330} /></Sky>;
  },
  caption: () => {
    overlay({
      active: true, mode: 'hybrid', status: 'acting',
      cursor: { visible: true, x: 400, y: 60, clicking: false, label: 'Opening the calendar' },
      annotations: [],
      caption: { id: 'c', text: 'You can have lunch at half past twelve. After that you are free until three.', speaker: 'chute', mode: 'hybrid', visible: true, updatedAt: 0 },
    });
    return <Sky><div className="screen"><OverlayApp /></div></Sky>;
  },
  asks: () => {
    app({
      pendingQuestion: {
        id: 'q', sessionId: 's', kind: 'approval', question: 'Send this message to Sam?', suggestions: [], createdAt: 0,
        approval: { risk: 'send', app: 'Mail', draft: 'Hi Sam, I can’t make it tonight. Sorry!' },
      },
    });
    return <Sky><App top={10} height={370} /></Sky>;
  },
  settings: () => {
    app({ expandedPanel: 'home' });
    return <Sky><App top={10} height={650} /></Sky>;
  },
  later: () => {
    app({
      proposals: [{
        id: 'p', notes: [],
        draft: { trigger: { kind: 'file', folder: 'Downloads', contains: 'invoice' }, conditions: [], steps: [{ do: 'task', prompt: 'move it to Invoices and put the total in my sheet' }], oneTime: false, sendTo: [] },
      }],
    });
    return <Sky><App top={10} height={380} /></Sky>;
  },
  icon: () => <div className="icon"><img src="/website/public/assets/logo.svg" alt="" /></div>,
  home: () => <div className="icon home"><img src="/website/public/assets/logo.svg" alt="" /></div>,
};

createRoot(document.getElementById('root')!).render(SCENES[location.hash.slice(1)]());
