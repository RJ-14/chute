import React, { useState } from 'react';
import { X } from 'lucide-react';
import { BUILD_GUIDE, NEW_VERSION } from '../../shared/lastFree';
import { openPage } from '../openPage';

/** This is the last ready-made free version. Said at every start, and it can be put away until the next one. */
export const OutdatedCard: React.FC = () => {
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  return (
    <section className="chute-card no-drag" aria-label="Outdated version">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-semibold text-amber-300">You are running an outdated version of Chute</p>
          <p className="mt-1 text-[15px] leading-snug">
            It keeps working, but gets no more updates. The new one is much better: it knows who is talking, and hears you in a noisy room.
            Build it yourself for free, or donate less than the price of a cup of tea and get it ready-made.
          </p>
          <p className="mt-1 text-[13px] leading-snug text-slate-400">Donations help pay for the hours, hardware and subscriptions that keep Chute and my other projects going.</p>
        </div>
        <button type="button" className="btn-icon" aria-label="Close until the next start" onClick={() => setClosed(true)}>
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={() => openPage(NEW_VERSION)}>
          Donate and get it
        </button>
        <button type="button" className="btn" onClick={() => openPage(BUILD_GUIDE)}>
          Build it yourself
        </button>
      </div>
    </section>
  );
};
