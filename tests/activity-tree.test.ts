import test from "node:test";
import assert from "node:assert/strict";
import { ACTIVITY_TREE_FLOW_LABELS, buildActivityTreeHref } from "../src/lib/activity-tree";
import { parseListQuery } from "../src/lib/query-builder";

test("activity tree links serialize exact My Leads filters and readable activity-flow labels", () => {
  const methodUrl = buildActivityTreeHref({ status: "OLD", action: "WHATSAPP", flow: "whatsapp" });
  const parsedUrl = new URL(methodUrl, "http://localhost");
  assert.deepEqual(parseListQuery(parsedUrl.searchParams).filters, {
    activityDate: ["today"],
    status: ["OLD"],
    activityAction: ["WHATSAPP"],
    activityFlow: ["whatsapp"],
  });
  assert.equal(buildActivityTreeHref({ flow: "no-response" }), "/sales/my-leads?filter.activityDate=today&filter.activityFlow=no-response");
  assert.equal(ACTIVITY_TREE_FLOW_LABELS.call, "Call");
  assert.equal(ACTIVITY_TREE_FLOW_LABELS["detail-shared"], "Detail Shared");
  assert.equal(buildActivityTreeHref({ status: "NEW", flow: "ordered" }), "/sales/my-leads?filter.activityDate=today&filter.status=NEW&filter.activityFlow=ordered");
  assert.equal(ACTIVITY_TREE_FLOW_LABELS.ordered, "Ordered");
});
