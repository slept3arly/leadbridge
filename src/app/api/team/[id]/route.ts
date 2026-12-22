import { NextResponse } from "next/server";
import { apiError, handleApiError, withPermissionAuthorization } from "@/lib/api";
import { invalidateUserManagementCaches } from "@/lib/cache-tags";
import { Permission } from "@/lib/permissions";
import { managerTeamMemberUpdateSchema } from "@/lib/validation";
import { userService } from "@/services/user.service";

export const GET = withPermissionAuthorization<{ params: Promise<{ id: string }> }>(
  Permission.MANAGE_TEAM,
  async (_request, context, session) => {
    const { id } = await context.params;
    try {
      const member = await userService.getTeamMember(session.user.id, id);
      return NextResponse.json(member);
    } catch (error) {
      return handleApiError(error, "Failed to load team member.");
    }
  },
);

export const PATCH = withPermissionAuthorization<{ params: Promise<{ id: string }> }>(
  Permission.MANAGE_TEAM,
  async (request, context, session) => {
    const { id } = await context.params;
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return apiError("Invalid JSON body.", 400);
    }

    const parsed = managerTeamMemberUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
    }

    try {
      const { user, affectedManagerIds } = await userService.updateTeamMember(id, parsed.data, session.user);
      invalidateUserManagementCaches(affectedManagerIds);
      return NextResponse.json(user);
    } catch (error) {
      return handleApiError(error, "Failed to update team member.");
    }
  },
);
