import React from 'react';
import type { BarState } from '../../shared/extensions';

/** The bar while a device is connected, and the question before one is added. Names come from outside, so they are only ever text. */
export const SessionBarPage: React.FC<{ state: BarState; answer: (yes: boolean) => void }> = ({ state, answer }) => {
  if (state.kind === 'bar') {
    return (
      <div role="status" className="flex h-screen items-center gap-3 px-4 text-[14px] text-slate-50">
        <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full bg-red-500" />
        <p className="min-w-0 flex-1 truncate">
          <strong>{state.device}</strong> is connected
        </p>
        {state.keys && <kbd className="shrink-0 text-[12px] text-slate-400">{state.keys}</kbd>}
        <button type="button" className="btn shrink-0" onClick={() => answer(false)}>
          Disconnect
        </button>
      </div>
    );
  }
  return (
    <div role="dialog" aria-labelledby="question" className="flex h-screen flex-col gap-4 p-6 text-slate-50">
      <h1 id="question" className="text-[20px]">
        Is this your device?
      </h1>
      <p className="break-words text-[15px]">
        <strong>{state.device}</strong> must show these three pictures:
      </p>
      <p className="text-center text-[52px] tracking-[0.3em]">{state.pictures.join('')}</p>
      <p className="flex-1 text-[14px] text-slate-300">If you say yes, it can give Chute tasks, see this screen, and use the mouse and keyboard, until you remove it in the settings.</p>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn" autoFocus onClick={() => answer(false)}>
          No
        </button>
        <button type="button" className="btn-primary" onClick={() => answer(true)}>
          Yes, it is mine
        </button>
      </div>
    </div>
  );
};
