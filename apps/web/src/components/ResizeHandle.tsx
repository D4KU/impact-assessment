import { useRef } from "react";

/**
 * A draggable vertical divider that controls the width of a neighbouring column.
 * `invert`: the controlled column lies to the right of the handle, so dragging left makes it wider.
 * Double-click resets to `defaultValue`. Pointer capture keeps the drag going when the cursor leaves the handle.
 */
export function ResizeHandle({ value, onChange, min, max, defaultValue, invert = false }: {
  value: number;
  onChange: (width: number) => void;
  min: number;
  max: number | (() => number);
  defaultValue: number;
  invert?: boolean;
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const clamp = (w: number) => Math.round(Math.min(typeof max === "function" ? max() : max, Math.max(min, w)));
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    start.current = null;
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  return (
    <div
      role="separator" aria-orientation="vertical" aria-valuenow={value} aria-valuemin={min}
      title="Drag to resize, double-click to reset"
      className="group relative z-10 -mx-[3px] w-[6px] shrink-0 cursor-col-resize touch-none"
      onPointerDown={(e) => {
        start.current = { x: e.clientX, w: value };
        e.currentTarget.setPointerCapture(e.pointerId);
        document.body.style.userSelect = "none"; // no text selection while dragging
        document.body.style.cursor = "col-resize";
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const dx = e.clientX - start.current.x;
        onChange(clamp(start.current.w + (invert ? -dx : dx)));
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => onChange(clamp(defaultValue))}
    >
      <div className="mx-auto h-full w-[2px] rounded bg-transparent transition-colors group-hover:bg-ink/30 group-active:bg-ink/60" />
    </div>
  );
}
