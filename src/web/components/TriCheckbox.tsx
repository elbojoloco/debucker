import type { CheckState } from "../lib/selection";
import { cn } from "../lib/utils";

export function TriCheckbox({
  state,
  onToggle,
  "aria-label": ariaLabel,
  className,
}: {
  state: CheckState;
  onToggle: (shiftKey: boolean) => void;
  "aria-label"?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "indeterminate" ? "mixed" : state === "checked"}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle(e.shiftKey);
      }}
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        state === "unchecked"
          ? "border-border bg-bg hover:border-muted"
          : "border-accent bg-accent text-white",
        className,
      )}
    >
      {state === "checked" && (
        <svg
          viewBox="0 0 12 12"
          className="size-2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path d="M2.5 6.5L5 9l4.5-5.5" />
        </svg>
      )}
      {state === "indeterminate" && (
        <svg
          viewBox="0 0 12 12"
          className="size-2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M2.5 6h7" />
        </svg>
      )}
    </button>
  );
}
