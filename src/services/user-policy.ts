import { ServiceError } from "@/lib/service-errors";
import { isSalesManager, SalesPrivilege } from "@/lib/permissions";

export type UserActor = {
  id: string;
  role: string;
  salesPrivilege?: string | null;
};

export type ManagedUserSnapshot = {
  id: string;
  role: string;
  salesPrivilege: string | null;
  managerId: string | null;
  isDeleted: boolean;
};

/**
 * Pure server-side authorization guard verifying that a Sales Manager can
 * manage the given target user. Returns void when allowed or throws ServiceError.
 */
export function assertManagerCanTargetUser(actor: UserActor, target: ManagedUserSnapshot): void {
  if (!isSalesManager(actor)) {
    throw new ServiceError("Only sales managers can manage team members.", 403);
  }
  if (target.id === actor.id) {
    throw new ServiceError("Managers cannot modify their own account through team management.", 403);
  }
  if (target.isDeleted || target.role !== "SALES") {
    throw new ServiceError("Team member not found or access denied.", 404);
  }
  if (target.salesPrivilege !== SalesPrivilege.SENIOR && target.salesPrivilege !== SalesPrivilege.JUNIOR) {
    throw new ServiceError("Managers can only manage Senior and Junior salespeople.", 403);
  }
  if (target.managerId !== actor.id) {
    throw new ServiceError("Team member not found or access denied.", 404);
  }
}

export function normalizeAdminManagerId(
  role: string,
  salesPrivilege: string | null | undefined,
  managerId: string | null | undefined,
): string | null | undefined {
  if (role !== "SALES" || salesPrivilege === SalesPrivilege.MANAGER) {
    return null;
  }
  return managerId;
}

/**
 * Intersect optional client-supplied assignedUserId filters with a Manager's
 * verified direct team member IDs. Never widens scope beyond teamMemberIds.
 */
export function resolveTeamLeadAssigneeFilter(
  teamMemberIds: readonly string[],
  requestedAssigneeIds?: readonly string[],
): string[] {
  if (teamMemberIds.length === 0) return [];
  if (!requestedAssigneeIds?.length) return [...teamMemberIds];
  const allowed = new Set(teamMemberIds);
  return requestedAssigneeIds.filter((id) => allowed.has(id));
}
