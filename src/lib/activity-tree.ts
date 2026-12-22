export const ACTIVITY_TREE_FLOWS = [
  "worked",
  "call",
  "whatsapp",
  "responded",
  "no-response",
  "interested",
  "not-interested",
  "detail-shared",
  "positive",
  "ordered",
] as const;

export type ActivityTreeFlow = (typeof ACTIVITY_TREE_FLOWS)[number];

export const ACTIVITY_TREE_FLOW_LABELS: Record<ActivityTreeFlow, string> = {
  worked: "Worked Leads Today",
  call: "Call",
  whatsapp: "WhatsApp",
  responded: "Responded",
  "no-response": "No Response",
  interested: "Interested",
  "not-interested": "Not Interested",
  "detail-shared": "Detail Shared",
  positive: "Positive",
  ordered: "Ordered",
};

export function buildActivityTreeHref({
  status,
  action,
  flow,
}: {
  status?: "NEW" | "OLD" | "CONVERTED";
  action?: "CALL" | "WHATSAPP";
  flow?: ActivityTreeFlow;
} = {}) {
  const params = new URLSearchParams();
  params.set("filter.activityDate", "today");
  if (status) params.set("filter.status", status);
  if (action) params.set("filter.activityAction", action);
  if (flow) params.set("filter.activityFlow", flow);
  return `/sales/my-leads?${params.toString()}`;
}

/** Links to current NEW leads by their UTC creation date, using the signed-in Sales scope. */
export function buildNewLeadCreatedHref(createdToday: boolean, now = new Date()) {
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
  const params = new URLSearchParams();
  params.set("filter.status", "NEW");
  if (createdToday) params.set("dateFrom", startOfToday.toISOString());
  params.set("dateTo", new Date((createdToday ? startOfTomorrow : startOfToday).getTime() - 1).toISOString());
  return `/sales/my-leads?${params.toString()}`;
}
