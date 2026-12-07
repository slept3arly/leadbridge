export type ActivityFlowFilterTone =
  | "dark"
  | "brand"
  | "method"
  | "responded"
  | "noResponse"
  | "interested"
  | "notInterested"
  | "detail"
  | "positive"
  | "ordered"
  | "fallback";

export const ACTIVITY_FLOW_FILTER_STYLES: Record<ActivityFlowFilterTone, { chip: string; removeButton: string }> = {
  dark: {
    chip: "bg-slate-800 text-white border-slate-800 font-semibold",
    removeButton: "text-white/90 hover:bg-white/20 hover:text-white focus-visible:ring-white",
  },
  brand: {
    chip: "bg-[var(--color-brand)] text-white border-[var(--color-brand)] font-semibold",
    removeButton: "text-white/90 hover:bg-white/20 hover:text-white focus-visible:ring-white",
  },
  method: {
    chip: "bg-slate-100 text-slate-900 border-slate-300 font-semibold",
    removeButton: "text-slate-900 hover:bg-white/80 hover:text-slate-950 focus-visible:ring-slate-500",
  },
  responded: {
    chip: "bg-emerald-50 text-emerald-950 border-emerald-300 font-semibold",
    removeButton: "text-emerald-950 hover:bg-white/80 hover:text-emerald-950 focus-visible:ring-emerald-700",
  },
  noResponse: {
    chip: "bg-black text-white border-black font-semibold",
    removeButton: "text-white/90 hover:bg-white/20 hover:text-white focus-visible:ring-white",
  },
  interested: {
    chip: "bg-blue-50 text-blue-950 border-blue-300 font-semibold",
    removeButton: "text-blue-950 hover:bg-white/80 hover:text-blue-950 focus-visible:ring-blue-700",
  },
  notInterested: {
    chip: "bg-rose-50 text-rose-950 border-rose-300 font-semibold",
    removeButton: "text-rose-950 hover:bg-white/80 hover:text-rose-950 focus-visible:ring-rose-700",
  },
  detail: {
    chip: "bg-indigo-50 text-indigo-950 border-indigo-300 font-semibold",
    removeButton: "text-indigo-950 hover:bg-white/80 hover:text-indigo-950 focus-visible:ring-indigo-700",
  },
  positive: {
    chip: "bg-emerald-50 text-emerald-950 border-emerald-300 font-semibold",
    removeButton: "text-emerald-950 hover:bg-white/80 hover:text-emerald-950 focus-visible:ring-emerald-700",
  },
  ordered: {
    chip: "bg-violet-50 text-violet-950 border-violet-300 font-semibold",
    removeButton: "text-violet-950 hover:bg-white/80 hover:text-violet-950 focus-visible:ring-violet-700",
  },
  fallback: {
    chip: "bg-[var(--color-brand)]/10 text-[var(--color-brand-strong)] border-[var(--color-brand)]/30 font-semibold",
    removeButton: "text-[var(--color-brand-strong)] hover:bg-white/80 hover:text-[var(--color-brand-strong)] focus-visible:ring-[var(--color-brand)]",
  },
};

export function getActivityFlowFilterTone(label: string, status?: string): ActivityFlowFilterTone {
  const flowLabel = label.replace(/^Activity flow:\s*/i, "").trim().toLowerCase();
  if (flowLabel === "worked leads today") {
    const normalizedStatus = status?.toUpperCase() ?? "";
    if (normalizedStatus.includes("NEW")) return "brand";
    return "dark";
  }
  if (flowLabel === "old leads") return "dark";
  if (flowLabel === "new leads") return "brand";
  if (flowLabel === "call" || flowLabel === "whatsapp") return "method";
  if (flowLabel === "responded") return "responded";
  if (flowLabel === "no response") return "noResponse";
  if (flowLabel === "interested") return "interested";
  if (flowLabel === "not interested") return "notInterested";
  if (flowLabel === "detail shared") return "detail";
  if (flowLabel === "positive") return "positive";
  if (flowLabel === "ordered") return "ordered";
  return "fallback";
}
