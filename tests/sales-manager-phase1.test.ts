import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  can,
  formatSalesPrivilege,
  isSalesManager,
  Permission,
  SalesPrivilege,
} from "../src/lib/permissions";
import {
  adminUserUpdateSchema,
  managerTeamMemberCreateSchema,
  managerTeamMemberUpdateSchema,
  userSchema,
} from "../src/lib/validation";
import {
  assertManagerCanTargetUser,
  normalizeAdminManagerId,
} from "../src/services/user-policy";
import { canExportCategory } from "../src/lib/export/policy";
import { TAG } from "../src/lib/cache-tags";
import { ServiceError } from "../src/lib/service-errors";

test("permission matrix for ADMIN, MANAGER, SENIOR, JUNIOR, and null privilege", () => {
  const admin = { role: "ADMIN", salesPrivilege: null };
  const manager = { role: "SALES", salesPrivilege: SalesPrivilege.MANAGER };
  const senior = { role: "SALES", salesPrivilege: SalesPrivilege.SENIOR };
  const junior = { role: "SALES", salesPrivilege: SalesPrivilege.JUNIOR };
  const nullSales = { role: "SALES", salesPrivilege: null };

  const allPermissions = Object.values(Permission);
  for (const perm of allPermissions) {
    assert.equal(can(admin, perm), true, `ADMIN should have ${perm}`);
  }

  for (const perm of [
    Permission.CREATE_LEAD,
    Permission.DELETE_LEAD,
    Permission.ARCHIVE_LEAD,
    Permission.EXPORT_LEADS,
    Permission.MANAGE_TEAM,
    Permission.VIEW_TEAM_LEADS,
    Permission.VIEW_TEAM_DASHBOARD,
  ]) {
    assert.equal(can(manager, perm), true, `MANAGER should have ${perm}`);
  }

  for (const perm of [
    Permission.CREATE_LEAD,
    Permission.DELETE_LEAD,
    Permission.ARCHIVE_LEAD,
    Permission.EXPORT_LEADS,
  ]) {
    assert.equal(can(senior, perm), true, `SENIOR should have ${perm}`);
    assert.equal(can(junior, perm), false, `JUNIOR should not have ${perm}`);
    assert.equal(can(nullSales, perm), false, `null salesPrivilege should not have ${perm}`);
  }

  for (const perm of [
    Permission.MANAGE_TEAM,
    Permission.VIEW_TEAM_LEADS,
    Permission.VIEW_TEAM_DASHBOARD,
  ]) {
    assert.equal(can(senior, perm), false, `SENIOR should not have ${perm}`);
    assert.equal(can(junior, perm), false, `JUNIOR should not have ${perm}`);
    assert.equal(can(nullSales, perm), false, `null salesPrivilege should not have ${perm}`);
  }

  assert.equal(isSalesManager(manager), true);
  assert.equal(isSalesManager(senior), false);
  assert.equal(isSalesManager(junior), false);
  assert.equal(isSalesManager(admin), false);
});

test("formatSalesPrivilege renders Manager, Senior, Junior accurately", () => {
  assert.equal(formatSalesPrivilege("MANAGER"), "Manager");
  assert.equal(formatSalesPrivilege("SENIOR"), "Senior");
  assert.equal(formatSalesPrivilege("JUNIOR"), "Junior");
  assert.equal(formatSalesPrivilege(null), "-");
  assert.equal(formatSalesPrivilege(undefined), "-");
});

test("managerTeamMemberCreateSchema restricts privilege and rejects privileged fields", () => {
  assert.equal(
    managerTeamMemberCreateSchema.safeParse({
      name: "Alice Smith",
      email: "alice@example.com",
      password: "password123",
      salesPrivilege: "JUNIOR",
    }).success,
    true,
  );
  assert.equal(
    managerTeamMemberCreateSchema.safeParse({
      name: "Bob Jones",
      email: "bob@example.com",
      password: "password123",
      salesPrivilege: "SENIOR",
    }).success,
    true,
  );
  assert.equal(
    managerTeamMemberCreateSchema.safeParse({
      name: "Eve Manager",
      email: "eve@example.com",
      password: "password123",
      salesPrivilege: "MANAGER",
    }).success,
    false,
  );
  assert.equal(
    managerTeamMemberCreateSchema.safeParse({
      name: "Mallory",
      email: "mallory@example.com",
      password: "password123",
      salesPrivilege: "JUNIOR",
      managerId: "other-manager",
    }).success,
    false,
  );
  assert.equal(
    managerTeamMemberCreateSchema.safeParse({
      name: "Mallory",
      email: "mallory@example.com",
      password: "password123",
      salesPrivilege: "JUNIOR",
      role: "ADMIN",
    }).success,
    false,
  );
});

test("managerTeamMemberUpdateSchema restricts fields and rejects privilege escalation", () => {
  assert.equal(managerTeamMemberUpdateSchema.safeParse({ salesPrivilege: "SENIOR" }).success, true);
  assert.equal(managerTeamMemberUpdateSchema.safeParse({ salesPrivilege: "JUNIOR", active: false }).success, true);
  assert.equal(managerTeamMemberUpdateSchema.safeParse({ salesPrivilege: "MANAGER" }).success, false);
  assert.equal(managerTeamMemberUpdateSchema.safeParse({ managerId: "other-manager" }).success, false);
  assert.equal(managerTeamMemberUpdateSchema.safeParse({ role: "ADMIN" }).success, false);
  assert.equal(managerTeamMemberUpdateSchema.safeParse({ password: "newpassword123" }).success, false);
});

test("Admin schemas allow MANAGER and optional managerId", () => {
  assert.equal(
    userSchema.safeParse({
      name: "Team Lead",
      email: "lead@example.com",
      password: "password123",
      role: "SALES",
      salesPrivilege: "MANAGER",
      managerId: null,
    }).success,
    true,
  );
  assert.equal(
    adminUserUpdateSchema.safeParse({
      salesPrivilege: "SENIOR",
      managerId: "mgr-1",
    }).success,
    true,
  );
  assert.equal(
    adminUserUpdateSchema.safeParse({
      salesPrivilege: "MANAGER",
      managerId: null,
    }).success,
    true,
  );
});

test("assertManagerCanTargetUser enforces strict assigned-team scope", () => {
  const manager = { id: "mgr-1", role: "SALES", salesPrivilege: "MANAGER" };
  const senior = { id: "snr-1", role: "SALES", salesPrivilege: "SENIOR" };

  assert.doesNotThrow(() =>
    assertManagerCanTargetUser(manager, {
      id: "rep-1",
      role: "SALES",
      salesPrivilege: "JUNIOR",
      managerId: "mgr-1",
      isDeleted: false,
    }),
  );

  const expectStatus = (fn: () => void, expectedStatus: number) => {
    assert.throws(fn, (err: unknown) => {
      assert.ok(err instanceof ServiceError);
      assert.equal(err.status, expectedStatus);
      return true;
    });
  };

  expectStatus(() => assertManagerCanTargetUser(senior, { id: "rep-1", role: "SALES", salesPrivilege: "JUNIOR", managerId: "mgr-1", isDeleted: false }), 403);
  expectStatus(() => assertManagerCanTargetUser(manager, { id: "mgr-1", role: "SALES", salesPrivilege: "MANAGER", managerId: null, isDeleted: false }), 403);
  expectStatus(() => assertManagerCanTargetUser(manager, { id: "mgr-2", role: "SALES", salesPrivilege: "MANAGER", managerId: null, isDeleted: false }), 403);
  expectStatus(() => assertManagerCanTargetUser(manager, { id: "adm-1", role: "ADMIN", salesPrivilege: null, managerId: null, isDeleted: false }), 404);
  expectStatus(() => assertManagerCanTargetUser(manager, { id: "rep-2", role: "SALES", salesPrivilege: "SENIOR", managerId: "mgr-2", isDeleted: false }), 404);
  expectStatus(() => assertManagerCanTargetUser(manager, { id: "rep-3", role: "SALES", salesPrivilege: "JUNIOR", managerId: null, isDeleted: false }), 404);
  expectStatus(() => assertManagerCanTargetUser(manager, { id: "rep-4", role: "SALES", salesPrivilege: "JUNIOR", managerId: "mgr-1", isDeleted: true }), 404);
});

test("normalizeAdminManagerId prevents Admin and Manager users from having a manager", () => {
  assert.equal(normalizeAdminManagerId("ADMIN", null, "mgr-1"), null);
  assert.equal(normalizeAdminManagerId("SALES", "MANAGER", "mgr-1"), null);
  assert.equal(normalizeAdminManagerId("SALES", "SENIOR", "mgr-1"), "mgr-1");
  assert.equal(normalizeAdminManagerId("SALES", "JUNIOR", null), null);
  assert.equal(normalizeAdminManagerId("SALES", "JUNIOR", undefined), undefined);
});

test("export policy allows MANAGER own CRM exports and denies Admin-only exports", () => {
  const manager = { id: "mgr-1", role: "SALES", salesPrivilege: "MANAGER" };
  assert.equal(canExportCategory(manager, "leads"), true);
  assert.equal(canExportCategory(manager, "activities"), true);
  assert.equal(canExportCategory(manager, "follow-ups"), true);
  assert.equal(canExportCategory(manager, "notes"), true);
  assert.equal(canExportCategory(manager, "users"), false);
  assert.equal(canExportCategory(manager, "providers"), false);
  assert.equal(canExportCategory(manager, "connectors"), false);
  assert.equal(canExportCategory(manager, "sync-history"), false);
  assert.equal(canExportCategory(manager, "reports"), false);
});

test("Better Auth config disables client input for salesPrivilege and managerId", () => {
  const authSource = readFileSync(join(process.cwd(), "src/lib/auth.ts"), "utf8");
  assert.match(authSource, /salesPrivilege:\s*\{[^}]*input:\s*false/);
  assert.match(authSource, /managerId:\s*\{[^}]*input:\s*false/);
});

test("TAG.TEAM_DASHBOARD produces isolated per-manager tag", () => {
  assert.equal(TAG.TEAM_DASHBOARD("mgr-1"), "dashboard:team:mgr-1");
  assert.notEqual(TAG.TEAM_DASHBOARD("mgr-1"), TAG.TEAM_DASHBOARD("mgr-2"));
});
