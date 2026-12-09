// Small hand-rolled components in the shadcn manner: plain elements, Tailwind classes, brand tokens.
import { type ButtonHTMLAttributes, type ReactNode, useEffect, useState } from "react";
import { Loader2, MoreHorizontal, X } from "lucide-react";
import type { FactRef, NodeState } from "../api";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");
export { cx };

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "outline" | "ghost"; size?: "sm" | "md"; busy?: boolean };
export function Button({ variant = "outline", size = "md", busy, className, children, disabled, ...rest }: BtnProps) {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] border transition-colors",
        size === "sm" ? "h-7 px-2 text-[12.5px]" : "h-8.5 px-3 text-[13.5px]",
        variant === "primary" && "border-ink bg-ink text-white hover:border-pink hover:bg-pink hover:text-ink",
        variant === "outline" && "border-line bg-paper text-ink hover:border-ink",
        variant === "ghost" && "border-transparent text-ink-2 hover:bg-panel-2 hover:text-ink",
        className,
      )}
    >
      {busy && <Loader2 size={13} className="animate-spin" />}
      {children}
    </button>
  );
}

export function Chip({ children, tone = "plain", title, onClick }: { children: ReactNode; tone?: "plain" | "lav" | "ink" | "warn" | "mute"; title?: string; onClick?: () => void }) {
  const cls = cx(
    "mono inline-flex h-[19px] items-center rounded-[4px] border px-1.5 text-[10.5px] uppercase tracking-wide",
    tone === "plain" && "border-line bg-paper text-ink-2",
    tone === "lav" && "border-lav bg-lav-soft text-ink",
    tone === "ink" && "border-ink bg-ink text-white",
    tone === "warn" && "border-warn/30 bg-warn-soft text-warn",
    tone === "mute" && "border-transparent bg-panel-2 text-ink-3",
    onClick && "hover:border-ink",
  );
  return onClick ? <button className={cls} title={title} onClick={onClick}>{children}</button> : <span className={cls} title={title}>{children}</span>;
}

/** A company fact, cited by id. Hover or click shows the statement. */
export function FactChip({ fact }: { fact: FactRef }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button className="mono inline-flex h-[19px] items-center rounded-[4px] border border-line bg-paper px-1.5 text-[10.5px] text-ink-2 hover:border-ink" onClick={() => setOpen((o) => !o)} onBlur={() => setOpen(false)} title={fact.statement}>
        {fact.id}
      </button>
      {open && (
        <span className="absolute left-0 top-6 z-30 w-72 rounded-[6px] border border-ink bg-paper p-2 text-[12.5px] leading-snug text-ink">
          <span className="eyebrow block pb-1">Company fact {fact.id}</span>
          {fact.statement}
        </span>
      )}
    </span>
  );
}

export function StateMark({ state, blocked, size = 10 }: { state: NodeState; blocked?: boolean; size?: number }) {
  if (state === "needs_info" && !blocked) return <span className="mono inline-flex h-[15px] w-[15px] items-center justify-center rounded-full bg-lav text-[10px] text-ink">?</span>;
  if (state === "unchecked") return <span className="inline-block h-px w-[10px] bg-ink-3" style={{ margin: "0 2.5px" }} />;
  const filled = state === "applies" && !blocked;
  return <span className={cx("inline-block rounded-full border", filled ? "border-ink bg-ink" : "border-ink-3 bg-transparent")} style={{ width: size, height: size, margin: `0 ${(15 - size) / 2}px` }} />;
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: ReactNode }> }) {
  return (
    <div className="inline-flex rounded-[6px] border border-line bg-panel p-0.5">
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)} className={cx("h-6.5 rounded-[4px] px-2.5 text-[12.5px]", value === o.value ? "bg-paper text-ink" : "text-ink-2 hover:text-ink")}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A "more" button with the actions that are needed rarely. */
/**
 * `dot`: something in the menu is due; a dot on the button says so while it is closed.
 * `align`: the edge of the button the menu lines up with; "left" for a button near the left of its column.
 */
export function Menu({ items, title, dot, align = "right" }: { title: string; dot?: boolean; align?: "left" | "right"; items: Array<{ label: string; hint?: string; onClick: () => void }> }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative inline-block">
      <button title={title} onClick={() => setOpen((o) => !o)} className="relative flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-2 hover:bg-panel-2 hover:text-ink"><MoreHorizontal size={16} />{dot && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-pink" />}</button>
      {open && (
        <>
          <span className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <span className={cx("absolute top-8 z-40 block w-72 rounded-[6px] border border-ink bg-paper p-1", align === "left" ? "left-0" : "right-0")}>
            {items.map((it) => (
              <button key={it.label} onClick={() => { setOpen(false); it.onClick(); }} className="block w-full rounded px-2 py-1.5 text-left hover:bg-panel-2">
                <span className="block text-[13px]">{it.label}</span>
                {it.hint && <span className="block text-[11.5px] leading-snug text-ink-2">{it.hint}</span>}
              </button>
            ))}
          </span>
        </>
      )}
    </span>
  );
}

export function Modal({ title, onClose, children, wide }: { title: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink/30 p-10" onMouseDown={onClose}>
      <div className={cx("flex max-h-full w-full flex-col rounded-[10px] border border-ink bg-paper", wide ? "max-w-4xl" : "max-w-2xl")} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <div className="text-[15px]">{title}</div>
          <button onClick={onClose} className="rounded p-1 text-ink-2 hover:bg-panel-2" aria-label="Close"><X size={16} /></button>
        </div>
        <div className="scroll p-5">{children}</div>
      </div>
    </div>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return <div className="rounded-[6px] border border-warn/30 bg-warn-soft px-3 py-2 text-[13px] text-warn">{error instanceof Error ? error.message : String(error)}</div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-[10px] border border-dashed border-line bg-panel px-5 py-8 text-center">
      <div className="text-[15px]">{title}</div>
      {children && <div className="mx-auto mt-1.5 max-w-md text-[13px] text-ink-2">{children}</div>}
    </div>
  );
}

export const Spinner = () => <Loader2 size={15} className="animate-spin text-ink-2" />;

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between pb-2 pt-1">
      <div className="eyebrow">{children}</div>
      {right}
    </div>
  );
}
