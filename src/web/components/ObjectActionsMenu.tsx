import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import {
  MoreVertical,
  ExternalLink,
  Download,
  Pencil,
  Trash2,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "../lib/utils";
import type { ActionKind } from "./ActionConfirmModal";

interface ObjectActionsMenuProps {
  path: string;
  publicUrl: string;
  onAction: (action: ActionKind, path: string, publicUrl: string) => void;
  /** Folders: rename/delete only */
  folder?: boolean;
}

const ITEMS: {
  id: ActionKind;
  label: string;
  icon: typeof ExternalLink;
}[] = [
  { id: "view", label: "View in browser", icon: ExternalLink },
  { id: "download", label: "Download", icon: Download },
  { id: "rename", label: "Rename", icon: Pencil },
  { id: "delete", label: "Delete", icon: Trash2 },
];

export function ObjectActionsMenu({
  path,
  publicUrl,
  onAction,
  folder = false,
}: ObjectActionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const items = folder
    ? ITEMS.filter((i) => i.id === "rename" || i.id === "delete")
    : ITEMS;

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    setPos({
      top: rect.bottom + 4,
      left: Math.max(8, rect.right - 180),
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("click", close);
    document.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={btnRef}
            type="button"
            aria-label="Actions"
            onClick={(e) => {
              e.stopPropagation();
              setOpen((v) => !v);
            }}
            className={cn(
              "shrink-0 rounded p-1 text-muted hover:bg-border hover:text-text",
              open && "bg-border text-text",
            )}
          >
            <MoreVertical className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">Actions</TooltipContent>
      </Tooltip>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="fixed z-[100] min-w-[180px] overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-xl"
            style={{ top: pos.top, left: pos.left }}
          >
            {items.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-surface-hover",
                  id === "delete" && "text-danger hover:text-danger",
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  setOpen(false);
                  onAction(id, path, publicUrl);
                }}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
