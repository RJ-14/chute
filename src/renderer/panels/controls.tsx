import React from 'react';

/** One setting: what it is, one line on what it does, and the control. */
export const Row: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="flex cursor-pointer items-center justify-between gap-6 py-2.5">
    <span className="min-w-0">
      <span className="block text-sm text-slate-100">{label}</span>
      {hint && <span className="block text-[13px] leading-snug text-slate-400">{hint}</span>}
    </span>
    <span className="shrink-0">{children}</span>
  </label>
);

export const Toggle: React.FC<{ label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void }> = ({
  label,
  hint,
  checked,
  onChange,
}) => (
  <Row label={label} hint={hint}>
    <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
  </Row>
);

export const Group: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="panel-group">
    <h3 className="text-[13px] font-medium text-slate-400">{title}</h3>
    {children}
  </section>
);

export function Tabs<T extends string>({ value, options, onChange, label }: {
  value: T;
  options: Array<[T, string]>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 pb-3">
      {options.map(([id, name]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={`rounded-lg px-3 py-1.5 text-[13px] ${value === id ? 'bg-slate-800 text-slate-50' : 'text-slate-400 hover:text-slate-100'}`}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
