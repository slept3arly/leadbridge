import { Navbar } from "@/components/shared/navbar";
import { SignOutButton } from "@/components/shared/sign-out-button";
import { TeamManagementClient, type SerializedTeamMember } from "@/components/sales/team-management-client";
import { requireSalesPrivilege } from "@/lib/session";
import { userService } from "@/services/user.service";

export default async function SalesTeamPage() {
  const { user } = await requireSalesPrivilege("MANAGER");
  const initialResult = await userService.listTeamPage(user.id, new URLSearchParams({ page: "1", pageSize: "25" }));

  const serializedMembers: SerializedTeamMember[] = (
    initialResult.data as Array<{
      id: string;
      name: string;
      email: string;
      salesPrivilege: "JUNIOR" | "SENIOR";
      active: boolean;
      assignedLeads: number;
      lastLoginAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }>
  ).map((member) => ({
    id: member.id,
    name: member.name,
    email: member.email,
    salesPrivilege: member.salesPrivilege,
    active: member.active,
    assignedLeads: member.assignedLeads,
    lastLoginAt: member.lastLoginAt?.toISOString() ?? null,
    createdAt: member.createdAt.toISOString(),
    updatedAt: member.updatedAt.toISOString(),
  }));

  return (
    <>
      <Navbar
        title="Team Management"
        subtitle="Manage your assigned sales team and view their leads"
        showResync
        actions={<SignOutButton />}
      />
      <TeamManagementClient
        currentUserId={user.id}
        initialMembers={serializedMembers}
        initialMembersPagination={initialResult.pagination}
      />
    </>
  );
}
