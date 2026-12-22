import { NextResponse } from "next/server";
import { withApiAuthorization, withPermissionAuthorization, apiError, handleApiError } from "@/lib/api";
import { manualLeadPatchSchema } from "@/lib/validation";
import { leadService } from "@/services/lead.service";
import { Permission } from "@/lib/permissions";
import { mutateAndInvalidate } from "@/lib/cache-tags";
import { invalidateTeamDashboardsForUsers } from "@/services/team-cache-invalidation";

export const GET = withApiAuthorization<{ params: Promise<{ id: string }> }>(undefined, async (_request, context, session) => {
  const { id } = await context.params;
  return NextResponse.json(await leadService.getByIdForRead(id, session.user));
});

export const PATCH = withApiAuthorization<{ params: Promise<{ id: string }> }>(undefined, async (request, context, session) => {
  let body: unknown;
  try { body = await request.json(); } catch { return apiError("Invalid JSON body.", 400); }
  const parsed = manualLeadPatchSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await context.params;
  try {
    const result = await mutateAndInvalidate(
      session.user.id,
      () => leadService.update(id, parsed.data, session.user),
      (updated) => updated.changed ? updated.affectedUserIds : null,
    );
    if (result.changed) {
      await invalidateTeamDashboardsForUsers(result.affectedUserIds);
    }
    return NextResponse.json(result.lead);
  } catch (error) {
    return handleApiError(error, "Failed to update lead");
  }
});

export const DELETE = withPermissionAuthorization<{ params: Promise<{ id: string }> }>(Permission.DELETE_LEAD, async (_request, context, session) => {
  const { id } = await context.params;
  try {
    const deleted = await mutateAndInvalidate(
      session.user.id,
      () => leadService.remove(id, session.user),
      (deleted) => deleted.affectedUserIds,
    );
    await invalidateTeamDashboardsForUsers(deleted.affectedUserIds);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return handleApiError(error, "Failed to delete lead");
  }
});
