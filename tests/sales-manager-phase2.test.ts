import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  flattenNav,
  getNavigation,
  salesManagerPrimaryOrder,
  salesPrimaryOrder,
} from "../src/lib/navigation";
import { resolveTeamLeadAssigneeFilter } from "../src/services/user-policy";

test("Manager navigation exposes all 6 items directly with Team included", () => {
  const managerItems = flattenNav(getNavigation("SALES", true, true));
  const hrefs = managerItems.map((item) => item.href);

  assert.equal(managerItems.length, 6);
  for (const expected of salesManagerPrimaryOrder) {
    assert.ok(hrefs.includes(expected), `Manager navigation missing ${expected}`);
  }
  assert.deepEqual(salesManagerPrimaryOrder, [
    "/sales",
    "/sales/my-leads",
    "/sales/tasks",
    "/sales/team",
    "/sales/exports",
    "/sales/profile",
  ]);
});

test("Senior, Junior, and Admin navigation remain unchanged", () => {
  const seniorHrefs = flattenNav(getNavigation("SALES", true, false)).map((i) => i.href);
  assert.equal(seniorHrefs.includes("/sales/team"), false);
  assert.equal(seniorHrefs.includes("/sales/exports"), true);
  assert.deepEqual(salesPrimaryOrder, [
    "/sales",
    "/sales/my-leads",
    "/sales/tasks",
    "/sales/exports",
    "/sales/profile",
  ]);

  const juniorHrefs = flattenNav(getNavigation("SALES", false, false)).map((i) => i.href);
  assert.equal(juniorHrefs.includes("/sales/team"), false);
  assert.equal(juniorHrefs.includes("/sales/exports"), false);

  const adminHrefs = flattenNav(getNavigation("ADMIN", true, true)).map((i) => i.href);
  assert.equal(adminHrefs.includes("/sales/team"), false);
  assert.ok(adminHrefs.includes("/admin/users"));
});

test("resolveTeamLeadAssigneeFilter strictly intersects with direct team member IDs", () => {
  const teamIds = ["rep-1", "rep-2"];
  assert.deepEqual(resolveTeamLeadAssigneeFilter(teamIds), ["rep-1", "rep-2"]);
  assert.deepEqual(resolveTeamLeadAssigneeFilter(teamIds, ["rep-1"]), ["rep-1"]);
  assert.deepEqual(resolveTeamLeadAssigneeFilter(teamIds, ["rep-1", "other-rep", "mgr-self"]), ["rep-1"]);
  assert.deepEqual(resolveTeamLeadAssigneeFilter(teamIds, ["other-manager-rep"]), []);
  assert.deepEqual(resolveTeamLeadAssigneeFilter(teamIds, ["mgr-self"]), []);
  assert.deepEqual(resolveTeamLeadAssigneeFilter([], ["rep-1"]), []);
});

test("Phase 2 team API routes enforce server-side permissions and strict schemas", () => {
  const teamRoute = readFileSync(join(process.cwd(), "src/app/api/team/route.ts"), "utf8");
  assert.match(teamRoute, /withPermissionAuthorization\(Permission\.MANAGE_TEAM/);
  assert.match(teamRoute, /managerTeamMemberCreateSchema\.safeParse/);
  assert.match(teamRoute, /managerId:\s*session\.user\.id/);
  assert.match(teamRoute, /hashPassword/);

  const teamMemberRoute = readFileSync(join(process.cwd(), "src/app/api/team/[id]/route.ts"), "utf8");
  assert.match(teamMemberRoute, /Permission\.MANAGE_TEAM/);
  assert.match(teamMemberRoute, /managerTeamMemberUpdateSchema\.safeParse/);
  assert.match(teamMemberRoute, /userService\.updateTeamMember/);

  const teamLeadsRoute = readFileSync(join(process.cwd(), "src/app/api/team/leads/route.ts"), "utf8");
  assert.match(teamLeadsRoute, /Permission\.VIEW_TEAM_LEADS/);
  assert.doesNotMatch(teamLeadsRoute, /export const (POST|PATCH|PUT|DELETE)/);

  const teamPage = readFileSync(join(process.cwd(), "src/app/(dashboard)/sales/team/page.tsx"), "utf8");
  assert.match(teamPage, /requireSalesPrivilege\("MANAGER"\)/);
});

test("BottomNavigation disables overflow menu for Managers so all 6 items stay visible", () => {
  const bottomNav = readFileSync(
    join(process.cwd(), "src/components/shared/navigation/BottomNavigation.tsx"),
    "utf8",
  );
  assert.match(bottomNav, /const isManagerDock = role === "SALES" && salesCanManageTeam;/);
  assert.match(bottomNav, /const overflowCount = isManagerDock \? 0 :/);
  assert.match(bottomNav, /hiddenUntilDesktop=\{!isManagerDock && i >= 3\}/);
});
