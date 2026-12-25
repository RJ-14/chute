import React, { useLayoutEffect, useRef } from 'react';
import { ChevronRight } from 'lucide-react';

/** One place in the descent. With `items` you can go further down; without, this is the ground. */
export interface Stop {
  id: string;
  title: string;
  note?: string;
  /** Something went wrong here. */
  problem?: boolean;
  /** More words it can be found by. */
  words?: string;
  items?: Stop[];
  body?: React.ReactNode;
  /** Does something instead of going down. */
  onOpen?: () => void;
}

const HEIGHTS = ['Overview', 'List', 'Detail'] as const;
const split = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);
const says = (s: Stop, words: string[]) => words.every((w) => `${s.title} ${s.words ?? ''}`.toLowerCase().includes(w));
const holds = (s: Stop, words: string[]): boolean => says(s, words) || (s.items ?? []).some((i) => holds(i, words));

export interface View {
  path: Stop[];
  /** What is listed here, filtered. */
  items: Stop[];
  /** The text led further down than where the user was. */
  jumped: boolean;
}

/** Where a remembered path and the typed text lead. Goes down by itself while exactly one thing matches. */
export function follow(stops: Stop[], base: string[], text: string): View {
  const path: Stop[] = [];
  let items = stops;
  for (const id of base) {
    const next = items.find((s) => s.id === id);
    if (!next) break;
    path.push(next);
    items = next.items ?? [];
  }
  const words = split(text);
  let jumped = false;
  while (words.length > 0) {
    const hits = items.filter((s) => holds(s, words));
    const only = hits.length === 1 && !hits[0].onOpen && text.trim().length > 1 ? hits[0] : undefined;
    if (!only) return { path, items: hits, jumped };
    path.push(only);
    jumped = true;
    items = only.items ?? [];
    if (says(only, words)) break;
  }
  return { path, items, jumped };
}

export const heightOf = (path: Stop[]): 0 | 1 | 2 => (path.length === 0 ? 0 : !path.at(-1)!.items?.length ? 2 : (Math.min(path.length, 2) as 1 | 2));

/** The path for another height: up along the way you came, down along the first of everything. */
export function moveTo(stops: Stop[], path: Stop[], height: number): Stop[] {
  let next = path;
  if (height < heightOf(path)) return height === 0 ? [] : path.length > 1 ? path.slice(0, height) : [];
  while (heightOf(next) < height) {
    const first = (next.length ? next.at(-1)!.items : stops)?.find((s) => !s.onOpen);
    if (!first) break;
    next = [...next, first];
  }
  return next;
}

const Parachute = () => (
  <svg viewBox="0 0 46 46" width="40" height="40" aria-hidden="true">
    <path d="M4 18Q23-4 42 18L35 21Q23 14 11 21Z" fill="#fff" />
    <path d="M9 20L22 36M37 20L24 36M23 17V34" stroke="#fff" strokeWidth="1.6" />
    <circle cx="23" cy="38" r="5" fill="#1f5eff" />
  </svg>
);

/** One subject, seen from three heights: everything at once, a list, one thing. */
export const Descent: React.FC<{
  title: string;
  stops: Stop[];
  view: View;
  empty?: string;
  onGo: (path: string[]) => void;
  onHome: () => void;
}> = ({ title, stops, view, empty, onGo, onHome }) => {
  const { path, items } = view;
  const here = path.at(-1);
  const height = heightOf(path);
  const key = path.map((s) => s.id).join('/');
  const root = useRef<HTMLDivElement | null>(null);
  const last = useRef<{ key: string; ids: string[] }>({ key, ids: path.map((s) => s.id) });
  const go = (to: Stop[]) => onGo(to.map((s) => s.id));

  // Whoever moves by keyboard keeps a place to go on from: the item they came out of, else the first one.
  useLayoutEffect(() => {
    const before = last.current;
    if (before.key === key) return;
    last.current = { key, ids: path.map((s) => s.id) };
    const lost = !document.activeElement || document.activeElement === document.body;
    if (!lost || !root.current) return;
    const listed = [...root.current.querySelectorAll<HTMLElement>('[data-stop]')];
    const from = before.ids.length > path.length ? before.ids[path.length] : undefined;
    (listed.find((el) => el.dataset.stop === from) ?? listed[0] ?? root.current.querySelector<HTMLElement>('.descent-body'))?.focus();
  }, [key, path]);

  return (
    <div ref={root} className="flex h-full gap-5 p-4">
      <div className="descent-rail">
        <i style={{ top: `${18 + height * 32}%` }}>
          <Parachute />
        </i>
        <input
          type="range"
          min={0}
          max={2}
          step={1}
          value={2 - height}
          aria-label="Height"
          aria-valuetext={HEIGHTS[height]}
          title="Drag to go up or down"
          onChange={(e) => go(moveTo(stops, path, 2 - Number(e.target.value)))}
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <nav aria-label="Where you are" className="flex shrink-0 items-center gap-1 pb-2 text-[13px] text-slate-400">
          <button type="button" className="crumb" onClick={onHome}>
            Chute
          </button>
          {[{ id: '', title }, ...path].map((s, i, all) => (
            <React.Fragment key={s.id || 'top'}>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
              <button type="button" className="crumb min-w-0 truncate" aria-current={i === all.length - 1 ? 'page' : undefined} onClick={() => go(path.slice(0, i))}>
                {s.title}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div key={key} data-height={height} className="descent-body min-h-0 flex-1 overflow-y-auto pr-2" tabIndex={-1}>
          {here?.body && <div className="pb-4">{here.body}</div>}
          {items.map((s) => (
            <button key={s.id} type="button" data-stop={s.id} className="stop" onClick={() => (s.onOpen ? s.onOpen() : go([...path, s]))}>
              <span className="min-w-0 flex-1">
                <span className={`stop-title block truncate text-[15px] ${s.problem ? 'text-amber-300' : ''}`}>{s.title}</span>
                {s.note && <span className="block truncate text-[13px] text-slate-400">{s.note}</span>}
              </span>
              <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
          ))}
          {items.length === 0 && !here?.body && <p className="py-3 text-sm text-slate-400">{(here ? here.items : stops)?.length ? 'Nothing here matches.' : empty}</p>}
        </div>
      </div>
    </div>
  );
};
