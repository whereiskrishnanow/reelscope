import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode, type KeyboardEvent } from 'react';
import { AlertTriangle, Check, ChevronDown, Info, X, XCircle } from 'lucide-react';
import { scoreTone } from '../lib/format';
import { fmtTime } from '../lib/format';
import type { CheckStatus } from '../lib/types';
import { useIsMobile } from '../lib/hooks';

// ---------- Score ring ----------
export function ScoreRing({ score, size = 96, stroke = 8, label }: { score: number | null; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const tone = scoreTone(score);
  const v = score ?? 0;
  return (
    <div className="score-ring" style={{ width: size, height: size }} role="img" aria-label={`${label ?? 'Score'}: ${score ?? 'not scored'} out of 100`}>
      <svg width={size} height={size} aria-hidden="true">
        <circle className="track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className={`value tone-${tone}`} cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v / 100)} />
      </svg>
      <div className="num" aria-hidden="true">
        <div>
          <strong style={{ fontSize: size * 0.32 }}>{score ?? '—'}</strong>
          {size >= 80 && <div className="subtle" style={{ fontSize: Math.max(12, size * 0.12), marginTop: 2 }}>/ 100</div>}
        </div>
      </div>
    </div>
  );
}

export function ScorePill({ score, label }: { score: number | null | undefined; label?: string }) {
  const tone = scoreTone(score ?? null);
  return (
    <span className="score-pill" aria-label={`${label ? label + ' ' : ''}score ${score ?? 'not available'}`}>
      <span className={`dot ${tone}`} aria-hidden="true" />
      {score ?? '—'}
    </span>
  );
}

export function Meter({ value, label }: { value: number | null; label: string }) {
  const tone = scoreTone(value);
  return (
    <div className={`meter ${tone}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value ?? 0} aria-label={label}>
      <span style={{ width: `${value ?? 0}%` }} />
    </div>
  );
}

export function StatusIcon({ status, size = 14 }: { status: CheckStatus | 'good' | 'bad'; size?: number }) {
  const cls = status === 'pass' || status === 'good' ? 'good' : status === 'fail' || status === 'bad' ? 'bad' : status === 'warn' ? 'warn' : 'info';
  const label = { good: 'Good', bad: 'Problem', warn: 'Could improve', info: 'Note' }[cls];
  const Icon = cls === 'good' ? Check : cls === 'bad' ? XCircle : cls === 'warn' ? AlertTriangle : Info;
  return (
    <span className={`pi ${cls}`} role="img" aria-label={label}>
      <Icon size={size} strokeWidth={2.4} aria-hidden="true" />
    </span>
  );
}

export function TimeChip({ t, onSeek, label }: { t: number; onSeek: (t: number) => void; label?: string }) {
  return (
    <button type="button" className="time-chip" onClick={() => onSeek(t)} aria-label={`Play from ${fmtTime(t)}${label ? `: ${label}` : ''}`}>
      {fmtTime(t)}
    </button>
  );
}

// ---------- Segmented control (radio group) ----------
export function Segmented<T extends string>({ value, onChange, options, label, block }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; block?: boolean }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + options.length) % options.length;
    onChange(options[n].value);
    refs.current[n]?.focus();
  };
  return (
    <div className={`seg${block ? ' block' : ''}`} role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => (refs.current[i] = el)}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          tabIndex={value === o.value ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- Switch ----------
export function Switch({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  const id = useId();
  return (
    <label className="switch-row" htmlFor={id}>
      <span className="txt">
        <strong>{label}</strong>
        {hint && <span>{hint}</span>}
      </span>
      <span className="switch">
        <input id={id} type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="track" />
        <span className="thumb" />
      </span>
    </label>
  );
}

// ---------- Select field ----------
export function SelectField({ label, value, onChange, options, hint, id: idProp }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; disabled?: boolean }[]; hint?: string; id?: string }) {
  const auto = useId();
  const id = idProp ?? auto;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} className="select" value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-h` : undefined}>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && <span className="hint" id={`${id}-h`}>{hint}</span>}
    </div>
  );
}

// ---------- Tabs ----------
export function Tabs<T extends string>({ value, onChange, tabs, label, fill, idBase }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: ReactNode }[]; label: string; fill?: boolean; idBase: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % tabs.length;
    if (e.key === 'ArrowLeft') n = (i - 1 + tabs.length) % tabs.length;
    if (e.key === 'Home') n = 0;
    if (e.key === 'End') n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault();
    onChange(tabs[n].value);
    refs.current[n]?.focus();
  };
  return (
    <div className={`tabs${fill ? ' fill' : ''}`} role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.value}
          ref={(el) => (refs.current[i] = el)}
          role="tab"
          type="button"
          id={`${idBase}-tab-${t.value}`}
          aria-controls={`${idBase}-panel-${t.value}`}
          aria-selected={value === t.value}
          tabIndex={value === t.value ? 0 : -1}
          onClick={() => onChange(t.value)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function TabPanel({ idBase, value, children }: { idBase: string; value: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${idBase}-panel-${value}`} aria-labelledby={`${idBase}-tab-${value}`} tabIndex={0} style={{ outline: 'none' }}>
      {children}
    </div>
  );
}

// ---------- Accordion ----------
export function Accordion({ title, subtitle, right, open, onToggle, children, id }: { title: ReactNode; subtitle?: ReactNode; right?: ReactNode; open: boolean; onToggle: () => void; children: ReactNode; id: string }) {
  return (
    <section className="acc" id={id}>
      <h3 style={{ margin: 0 }}>
        <button type="button" className="acc-trigger" aria-expanded={open} aria-controls={`${id}-panel`} onClick={onToggle}>
          <span className="acc-title">
            <strong>{title}</strong>
            {subtitle && <span>{subtitle}</span>}
          </span>
          {right}
          <ChevronDown size={20} className="chev" aria-hidden="true" />
        </button>
      </h3>
      {open && (
        <div className="acc-panel" id={`${id}-panel`}>
          {children}
        </div>
      )}
    </section>
  );
}

// ---------- Sheet: bottom sheet on phones, side panel on larger screens ----------
export function Sheet({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const mobile = useIsMobile();
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const onCancel = (e: Event) => {
      e.preventDefault();
      onClose();
    };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);
  return (
    <dialog
      ref={ref}
      className={`sheet ${mobile ? 'sheet-mobile' : 'sheet-side'}`}
      aria-labelledby={titleId}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <>
          {mobile && <div className="sheet-grab" aria-hidden="true" />}
          <div className="sheet-head">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
          </div>
          <div className="sheet-body">{children}</div>
          {footer && <div className="sheet-foot">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

// ---------- Menu ----------
export function Menu({ trigger, children, label }: { trigger: (p: { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' }) => ReactNode; children: (close: () => void) => ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    wrap.current?.querySelector<HTMLElement>('.menu button')?.focus();
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  const onMenuKey = (e: KeyboardEvent) => {
    const items = Array.from(wrap.current?.querySelectorAll<HTMLElement>('.menu button') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') (e.preventDefault(), items[(i + 1) % items.length]?.focus());
    if (e.key === 'ArrowUp') (e.preventDefault(), items[(i - 1 + items.length) % items.length]?.focus());
  };
  return (
    <div className="menu-wrap" ref={wrap}>
      {trigger({ onClick: () => setOpen((o) => !o), 'aria-expanded': open, 'aria-haspopup': 'menu' })}
      {open && (
        <div className="menu" role="menu" aria-label={label} onKeyDown={onMenuKey}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

// ---------- Toasts ----------
const ToastCtx = createContext<(msg: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<{ id: number; msg: string }[]>([]);
  const push = useCallback((msg: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-2), { id, msg }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {items.map((i) => (
          <div className="toast" key={i.id}>
            <Check size={16} aria-hidden="true" />
            {i.msg}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="ico" aria-hidden="true">{icon}</div>
      <h3>{title}</h3>
      {body && <p className="muted small" style={{ maxWidth: 420 }}>{body}</p>}
      {action}
    </div>
  );
}
