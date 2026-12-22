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
