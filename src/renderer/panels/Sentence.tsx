import React, { useEffect, useId, useRef, useState } from 'react';

export interface Choice {
  value: string;
  label: string;
  note?: string;
  picture?: React.ReactNode;
}

/** The part of a sentence that can be changed: pick another wording, or open something bigger. */
export interface Phrase {
  /** What it is about, for people who hear the page instead of seeing it. */
  name: string;
  label: string;
  value?: string;
  choices?: Choice[];
  onChange?: (value: string) => void;
  body?: React.ReactNode | ((close: () => void) => React.ReactNode);
  onOpen?: () => void;
}

/** Keeps the full stop or comma on the same line as the phrase before it. */
export const Glued: React.FC<{ mark?: string; children: React.ReactNode }> = ({ mark, children }) => (
  <span className="whitespace-nowrap">
    {children}
    {mark}
  </span>
);

/** A setting as a sentence. What you can change is underlined; the choices unfold below it. */
export const Sentence: React.FC<{ parts: Array<string | Phrase | false | undefined>; openName?: string; after?: React.ReactNode }> = ({ parts, openName, after }) => {
  const [open, setOpen] = useState<string | null>(parts.some((p) => typeof p === 'object' && p.name === openName) ? openName! : null);
  const id = useId();
  const root = useRef<HTMLDivElement | null>(null);
  const phrase = parts.find((p): p is Phrase => typeof p === 'object' && p.name === open);

  useEffect(() => {
    const find = (what: string) => root.current?.querySelector<HTMLElement>(what);
    if (open) (find('[role=radio][aria-checked=true]') ?? find('[role=radio]'))?.focus();
  }, [open]);

  const close = () => {
    const name = open;
    setOpen(null);
    [...(root.current?.querySelectorAll<HTMLElement>('.phrase') ?? [])].find((el) => el.dataset.name === name)?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const target = e.target as HTMLElement;
    if (!step || target.getAttribute('role') !== 'radio') return;
    e.preventDefault();
    e.stopPropagation();
    const all = [...root.current!.querySelectorAll<HTMLElement>('[role=radio]')];
    all[(all.indexOf(target) + step + all.length) % all.length]?.focus();
  };

  return (
    <div ref={root} onKeyDown={onKeyDown}>
      <p className="sentence">
        {parts.map((p, i) => {
          if (!p) return null;
          if (typeof p === 'string') return <React.Fragment key={i}>{typeof parts[i - 1] === 'object' ? p.replace(/^[.,]/, '') : p}</React.Fragment>;
          const next = parts.slice(i + 1).find(Boolean);
          return (
            <Glued key={p.name} mark={typeof next === 'string' && next === parts[i + 1] ? next.match(/^[.,]/)?.[0] : undefined}>
              <button
                type="button"
                className="phrase"
                data-name={p.name}
                aria-label={`${p.name}: ${p.label}`}
                aria-expanded={p.onOpen ? undefined : open === p.name}
                aria-controls={open === p.name ? id : undefined}
                onClick={() => (p.onOpen ? p.onOpen() : setOpen(open === p.name ? null : p.name))}
              >
                {p.label}
              </button>
            </Glued>
          );
        })}
        {after}
      </p>
      {phrase && (
        <div id={id} className="pb-3 pt-2">
          {(typeof phrase.body === 'function' ? phrase.body(close) : phrase.body) ?? (
            <div role="radiogroup" aria-label={phrase.name} className="flex flex-wrap gap-2">
              {phrase.choices?.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={c.value === phrase.value}
                  tabIndex={c.value === phrase.value ? 0 : -1}
                  onClick={() => {
                    if (c.value !== phrase.value) phrase.onChange?.(c.value);
                    close();
                  }}
                  className={`choice ${c.picture ? 'w-32 items-center' : 'max-w-64'}`}
                >
                  {c.picture}
                  <span>{c.label}</span>
                  {c.note && <span className="text-[13px] leading-snug text-slate-400">{c.note}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
