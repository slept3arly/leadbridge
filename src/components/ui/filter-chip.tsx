"use client";

import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export function FilterChip({
  label,
  onRemove,
  className,
  removeButtonClassName,
}: {
  label: string;
  onRemove: () => void;
  className?: string;
  removeButtonClassName?: string;
}) {
  return (
    <span className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-panel)] px-3 text-xs font-medium text-[var(--color-ink)]", className)}>
      {label}
      <button
        onClick={onRemove}
        className={cn("flex h-3.5 w-3.5 items-center justify-center rounded-full text-current transition hover:bg-slate-200 focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-current", removeButtonClassName)}
        aria-label={`Remove ${label} filter`}
      >
        <X size={10} />
      </button>
    </span>
  );
}
