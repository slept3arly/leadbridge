"use client";

import { FilterChip } from "@/components/ui/filter-chip";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import { ACTIVITY_FLOW_FILTER_STYLES, getActivityFlowFilterTone } from "@/lib/activity-flow-filter";

type ActiveFilter = {
  key: string;
  label: string;
};

export function ActiveFilters({
  filters,
  onRemove,
  onReset,
}: {
  filters: ActiveFilter[];
  onRemove: (key: string) => void;
  onReset: () => void;
}) {
  if (filters.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {filters.map((filter) => {
        const flowFilter = filter.key === "activityFlow";
        const status = filters.find(({ key }) => key === "status")?.label;
        const tone = flowFilter ? ACTIVITY_FLOW_FILTER_STYLES[getActivityFlowFilterTone(filter.label, status)] : undefined;
        return (
          <FilterChip
            key={filter.key}
            label={filter.label}
            onRemove={() => onRemove(filter.key)}
            className={tone?.chip}
            removeButtonClassName={tone?.removeButton}
          />
        );
      })}
      <Button variant="ghost" size="sm" onClick={onReset} className="gap-1.5 text-xs h-8">
        <RotateCcw size={12} />
        Reset
      </Button>
    </div>
  );
}
