import { useState, useCallback } from "react";
import { Copy, Check } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { copyText, cn } from "../lib/utils";

interface CopyButtonProps {
  text: string;
  className?: string;
  iconClassName?: string;
  label?: string;
}

export function CopyButton({
  text,
  className,
  iconClassName = "h-3.5 w-3.5",
  label = "Copy",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleClick = useCallback(
    async (e: React.MouseEvent) => {
      e.stopPropagation();
      await copyText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    },
    [text],
  );

  return (
    <Tooltip open={copied ? true : undefined}>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={(e) => void handleClick(e)}
          className={cn(
            "shrink-0 rounded p-1 text-muted transition-colors hover:bg-border hover:text-text",
            copied && "text-success",
            className,
          )}
          aria-label={label}
        >
          {copied ? (
            <Check className={iconClassName} />
          ) : (
            <Copy className={iconClassName} />
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        className={copied ? "bg-success text-white" : undefined}
      >
        {copied ? "Copied!" : label}
      </TooltipContent>
    </Tooltip>
  );
}
