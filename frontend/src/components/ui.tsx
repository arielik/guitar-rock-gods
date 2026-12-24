import { useEffect, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { useText } from '../i18n';

const looks = {
  main: 'bg-amber text-night font-bold hover:bg-[#ffd27a]',
  plain: 'bg-raised text-ink font-semibold border border-edge hover:border-soft',
  quiet: 'text-soft font-medium hover:text-ink hover:bg-raised',
} as const;

export function Button({ look = 'plain', className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { look?: keyof typeof looks }) {
  return <button type="button" className={`inline-flex w-fit items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-[15px] leading-tight transition-colors disabled:opacity-45 ${looks[look]} ${className}`} {...rest} />;
}

export function Page({ title, children, wide = false }: { title: string; children: ReactNode; wide?: boolean }) {
  const { t } = useText();
  useEffect(() => {
    document.title = `${title} · Guitar Rock Gods`;
  }, [title]);
  return (
    <main className={`mx-auto w-full ${wide ? 'max-w-6xl' : 'max-w-3xl'} px-5 pt-8 pb-16`}>
      <a href="#/" className="text-sm font-medium text-soft hover:text-ink">← {t('app.home')}</a>
      <h1 className="mt-2 mb-6 text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      {children}
    </main>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-edge bg-panel p-5 ${className}`}>{children}</section>;
}

export function Problem({ children }: { children: ReactNode }) {
  return <p role="alert" className="rounded-xl border border-bad/50 bg-bad/10 px-4 py-3 text-[15px] leading-relaxed">{children}</p>;
}

export function Check({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-2 text-[15px] ${ok ? 'text-mint' : 'text-soft'}`}>
      <span aria-hidden className={`grid size-5 place-items-center rounded-full border text-xs font-bold ${ok ? 'border-mint bg-mint/15' : 'border-edge'}`}>{ok ? '✓' : '·'}</span>
      {children}
    </span>
  );
}

export function Toggle({ on, onChange, label, note }: { on: boolean; onChange: (on: boolean) => void; label: string; note?: string }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
      <span aria-hidden className={`relative mt-0.5 h-6 w-10 shrink-0 rounded-full border transition-colors peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-mint ${on ? 'border-amber bg-amber' : 'border-soft/60 bg-raised'}`}>
        <span className={`absolute top-0.5 size-4.5 rounded-full transition-all ${on ? 'left-4.5 bg-night' : 'left-0.5 bg-soft'}`} />
      </span>
      <span>
        <span className="block text-[15px] font-medium">{label}</span>
        {note && <span className="block text-sm text-soft">{note}</span>}
      </span>
    </label>
  );
}

export function Stars({ n }: { n: number }) {
  const { t } = useText();
  return (
    <span role="img" aria-label={t('home.stars', { n })} className="tracking-wider">
      <span className="text-amber">{'★'.repeat(n)}</span>
      <span className="text-edge">{'★'.repeat(3 - n)}</span>
    </span>
  );
}

export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onClose={onClose} className={`m-auto max-h-[92dvh] ${wide ? 'w-[min(94vw,64rem)] max-w-none' : 'w-[min(92vw,34rem)]'} overflow-y-auto rounded-3xl border border-edge bg-panel p-0 text-ink shadow-2xl backdrop:bg-black/60`}>
      <div className="p-6">{children}</div>
    </dialog>
  );
}
