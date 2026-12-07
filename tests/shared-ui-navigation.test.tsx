import assert from "node:assert/strict";
import test from "node:test";
import { ActiveFilters } from "../src/components/shared/active-filters";
import { FilterChip } from "../src/components/ui/filter-chip";
import { ACTIVITY_FLOW_FILTER_STYLES, getActivityFlowFilterTone } from "../src/lib/activity-flow-filter";
import { getNavbarFallbackPath, navigateBackOrHome, reloadCurrentPage, shouldShowNavbarBack } from "../src/lib/navbar-navigation";

test("activity flow filter pills use the corresponding dashboard tree tone", () => {
  const cases = [
    ["Activity flow: Worked Leads Today", undefined, "dark"],
    ["Activity flow: Worked Leads Today", "Status: Old", "dark"],
    ["Activity flow: Worked Leads Today", "NEW", "brand"],
    ["Activity flow: Old Leads", undefined, "dark"],
    ["Activity flow: New Leads", undefined, "brand"],
    ["Activity flow: Call", undefined, "method"],
    ["Activity flow: WhatsApp", undefined, "method"],
    ["Activity flow: Responded", undefined, "responded"],
    ["Activity flow: Positive", undefined, "positive"],
    ["Activity flow: No Response", undefined, "noResponse"],
    ["Activity flow: Interested", undefined, "interested"],
    ["Activity flow: Not Interested", undefined, "notInterested"],
    ["Activity flow: Detail Shared", undefined, "detail"],
    ["Activity flow: Ordered", undefined, "ordered"],
    ["Activity flow: Future category", undefined, "fallback"],
  ] as const;

  for (const [label, status, expectedTone] of cases) {
    assert.equal(getActivityFlowFilterTone(label, status), expectedTone, label);
    assert.ok(ACTIVITY_FLOW_FILTER_STYLES[expectedTone].chip.includes("font-semibold"));
  }
  assert.match(ACTIVITY_FLOW_FILTER_STYLES.dark.removeButton, /hover:bg-white/);
  assert.match(ACTIVITY_FLOW_FILTER_STYLES.brand.removeButton, /hover:bg-white/);
});

test("ActiveFilters applies semantic classes and FilterChip preserves default/removal behavior", () => {
  let removed = "";
  const activeFilters = ActiveFilters({
    filters: [
      { key: "status", label: "Status: New" },
      { key: "activityFlow", label: "Activity flow: Worked Leads Today" },
    ],
    onRemove: (key) => { removed = key; },
    onReset: () => undefined,
  });
  assert.ok(activeFilters);
  const chipElements = activeFilters.props.children[0] as React.ReactElement<{ label: string; className?: string; removeButtonClassName?: string }>[];
  const flowChip = chipElements.find((element) => element.props.label.startsWith("Activity flow:"));
  assert.ok(flowChip);
  assert.equal(flowChip.props.className, ACTIVITY_FLOW_FILTER_STYLES.brand.chip);
  assert.equal(flowChip.props.removeButtonClassName, ACTIVITY_FLOW_FILTER_STYLES.brand.removeButton);

  const defaultChip = FilterChip({ label: "Status: New", onRemove: () => { removed = "status"; } });
  assert.match(defaultChip.props.className, /bg-\[var\(--color-panel\)\]/);
  const removeButton = defaultChip.props.children[1] as React.ReactElement<{ onClick: () => void }>;
  removeButton.props.onClick();
  assert.equal(removed, "status");
});

test("Navbar back visibility excludes dashboard roots and includes sales/admin subroutes", () => {
  assert.equal(shouldShowNavbarBack("/sales"), false);
  assert.equal(shouldShowNavbarBack("/admin"), false);
  assert.equal(shouldShowNavbarBack("/sales/my-leads"), true);
  assert.equal(shouldShowNavbarBack("/sales/tasks"), true);
  assert.equal(shouldShowNavbarBack("/admin/leads"), true);
  assert.equal(shouldShowNavbarBack("/admin/providers"), true);
  assert.equal(getNavbarFallbackPath("/sales/my-leads"), "/sales");
  assert.equal(getNavbarFallbackPath("/admin/leads"), "/admin");
});

test("Navbar back uses history when available and falls back to the role dashboard otherwise", () => {
  const calls: string[] = [];
  let scheduledRefresh: (() => void) | undefined;
  const shared = {
    back: () => calls.push("back"),
    push: (href: "/sales" | "/admin") => calls.push(`push:${href}`),
    refresh: () => calls.push("refresh"),
    scheduleRefresh: (callback: () => void) => { scheduledRefresh = callback; },
  };

  assert.equal(navigateBackOrHome({ pathname: "/sales/my-leads", historyLength: 2, ...shared }), "back");
  assert.deepEqual(calls, ["back"]);
  scheduledRefresh?.();
  assert.deepEqual(calls, ["back", "refresh"]);

  calls.length = 0;
  assert.equal(navigateBackOrHome({ pathname: "/admin/leads", historyLength: 1, ...shared }), "home");
  assert.deepEqual(calls, ["push:/admin", "refresh"]);
});

test("Refresh Page reloads the current page without navigating to another route", () => {
  let reloadCount = 0;
  reloadCurrentPage(() => { reloadCount += 1; });
  assert.equal(reloadCount, 1);
});
