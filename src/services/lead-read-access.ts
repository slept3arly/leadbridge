import { prisma } from "@/lib/prisma";
import { isSalesManager } from "@/lib/permissions";
import { ServiceError } from "@/lib/service-errors";

export type LeadReadActor = {
  id: string;
  role: string;
  salesPrivilege?: string | null;
};

/**
 * Separate read-only access check for leads and lead-related resources.
 * - ADMIN: any non-deleted lead
 * - SALES MANAGER: own leads OR leads assigned to their directly managed Junior/Senior team members
 * - SENIOR / JUNIOR: own leads only
 */
export async function assertLeadReadAccess(leadId: string, actor: LeadReadActor) {
  const where =
    actor.role === "ADMIN"
      ? { id: leadId, isDeleted: false }
      : isSalesManager(actor)
        ? {
            id: leadId,
            isDeleted: false,
            OR: [
              { assignedUserId: actor.id },
              {
                assignedUser: {
                  managerId: actor.id,
                  role: "SALES" as const,
                  salesPrivilege: { in: ["SENIOR" as const, "JUNIOR" as const] },
                  isDeleted: false,
                },
              },
            ],
          }
        : { id: leadId, isDeleted: false, assignedUserId: actor.id };

  const lead = await prisma.lead.findFirst({
    where,
    select: { id: true, assignedUserId: true },
  });
  if (!lead) {
    throw new ServiceError("Lead not found or access denied.", 404);
  }
  return lead;
}
