import { motion } from "framer-motion";
import { cn, formatNumber } from "../lib/utils";

interface StatCardProps {
  label: string;
  value: number | string;
  sub?: string;
  variant?: "default" | "success" | "warning" | "danger";
  onClick?: () => void;
  active?: boolean;
}

const variants = {
  default: "border-border hover:border-accent/50",
  success: "border-success/30 hover:border-success/60",
  warning: "border-warning/30 hover:border-warning/60",
  danger: "border-danger/30 hover:border-danger/60",
};

export function StatCard({
  label,
  value,
  sub,
  variant = "default",
  onClick,
  active,
}: StatCardProps) {
  return (
    <motion.button
      type="button"
      layout
      whileHover={{ scale: onClick ? 1.02 : 1 }}
      whileTap={{ scale: onClick ? 0.98 : 1 }}
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "flex min-w-0 flex-col gap-1 rounded-xl border bg-surface p-4 text-left transition-colors",
        variants[variant],
        onClick && "cursor-pointer",
        !onClick && "cursor-default",
        active && "ring-2 ring-accent ring-offset-2 ring-offset-bg",
      )}
    >
      <span className="text-xs font-medium uppercase tracking-wider text-muted">
        {label}
      </span>
      <span
        className="truncate text-2xl font-semibold tabular-nums"
        title={typeof value === "string" ? value : undefined}
      >
        {typeof value === "number" ? formatNumber(value) : value}
      </span>
      {sub && <span className="text-xs text-muted">{sub}</span>}
    </motion.button>
  );
}
