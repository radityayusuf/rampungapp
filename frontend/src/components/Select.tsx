import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Check } from 'lucide-react';

type Opt = { value: string; label: string; disabled?: boolean };

function readOptions(children: React.ReactNode): Opt[] {
  const out: Opt[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === 'option') {
      const p = child.props as any;
      out.push({ value: String(p.value ?? ''), label: String(p.children ?? p.value ?? ''), disabled: !!p.disabled });
    }
    if (child.type === 'optgroup' && (child.props as any)?.children) {
      React.Children.forEach((child.props as any).children, (c) => {
        if (React.isValidElement(c) && c.type === 'option') {
          const p = c.props as any;
          out.push({ value: String(p.value ?? ''), label: String(p.children ?? p.value ?? ''), disabled: !!p.disabled });
        }
      });
    }
  });
  return out;
}

export interface SelectProps {
  value?: string | number;
  onChange?: (e: { target: { value: string; name?: string } }) => void;
  children?: React.ReactNode;
  className?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  placeholder?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

/** Select kustom bertema pengganti elemen select native. */
export const Select: React.FC<SelectProps> = ({ value, onChange, children, className = '', id, name, disabled, placeholder = 'Pilih…', style, ...rest }) => {
  const options = useMemo(() => readOptions(children), [children]);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === String(value ?? ''));
  const label = current?.label ?? (value === undefined || value === '' ? placeholder : String(value));

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pick = (v: string) => {
    if (disabled) return;
    onChange?.({ target: { value: v, name } });
    setOpen(false);
  };

  return (
    <div ref={ref} className={`relative ${className.includes('w-auto') ? 'inline-block' : ''}`}>
      <button
        type="button"
        id={id}
        name={name}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={rest['aria-label']}
        disabled={disabled}
        onClick={() => !disabled && setOpen((o) => !o)}
        style={style}
        className={`input flex w-full items-center justify-between gap-2 text-left ${className} ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${open ? 'border-brand ring-2 ring-brand/15' : ''}`}
      >
        <span className={`min-w-0 truncate ${current ? 'text-arang' : 'text-arang-muted'}`}>{label}</span>
        <ChevronDown size={16} className={`shrink-0 text-arang-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div role="listbox" className="absolute z-50 mt-1 max-h-60 w-full min-w-[140px] overflow-auto rounded-xl border border-line bg-white p-1 shadow-pop">
          {options.map((o, i) => {
            const sel = o.value === String(value ?? '');
            return (
              <button
                key={o.value + '-' + i}
                type="button"
                role="option"
                aria-selected={sel}
                disabled={o.disabled}
                onClick={() => !o.disabled && pick(o.value)}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13.5px] ${sel ? 'bg-brand-soft font-semibold text-brand-ink' : 'text-arang hover:bg-canvas'} ${o.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
              >
                <span className="min-w-0 truncate">{o.label}</span>
                {sel && <Check size={14} className="shrink-0 text-brand" />}
              </button>
            );
          })}
          {options.length === 0 && <div className="px-2.5 py-2 text-[13px] text-arang-muted">Tidak ada pilihan</div>}
        </div>
      )}
    </div>
  );
};
