import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "../lib/utils";

interface ResizableSplitProps {
  left: ReactNode;
  right: ReactNode;
  storageKey: string;
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  className?: string;
}

function readStoredWidth(
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = parseInt(raw, 10);
    if (Number.isNaN(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  } catch {
    return fallback;
  }
}

export function ResizableSplit({
  left,
  right,
  storageKey,
  defaultWidth = 260,
  minWidth = 160,
  maxWidth = 560,
  className,
}: ResizableSplitProps) {
  const [width, setWidth] = useState(() =>
    readStoredWidth(storageKey, defaultWidth, minWidth, maxWidth),
  );
  const widthRef = useRef(width);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    widthRef.current = width;
  }, [width]);

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsDragging(true);
      const startX = e.clientX;
      const startWidth = widthRef.current;

      const onMove = (ev: PointerEvent) => {
        const next = Math.min(
          maxWidth,
          Math.max(minWidth, startWidth + ev.clientX - startX),
        );
        widthRef.current = next;
        setWidth(next);
      };

      const onUp = () => {
        setIsDragging(false);
        localStorage.setItem(storageKey, String(widthRef.current));
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };

      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    },
    [storageKey, minWidth, maxWidth],
  );

  return (
    <div className={cn("flex min-h-0 flex-1", className)}>
      <div
        className="flex min-h-0 shrink-0 flex-col overflow-hidden"
        style={{ width }}
      >
        {left}
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={minWidth}
        aria-valuemax={maxWidth}
        onPointerDown={onPointerDown}
        className={cn(
          "group relative z-10 w-1.5 shrink-0 cursor-col-resize touch-none",
          "bg-border/60 transition-colors hover:bg-accent/50",
          isDragging && "bg-accent",
        )}
      >
        <div className="absolute inset-y-0 -left-1 -right-1" />
      </div>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {right}
      </div>
    </div>
  );
}
