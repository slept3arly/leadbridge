import { NextResponse } from "next/server";
import { withApiAuthorization, apiError, handleApiError } from "@/lib/api";
import { followUpSchema } from "@/lib/validation";
import { followUpService } from "@/services/follow-up.service";
import { invalidateAfterMutation } from "@/lib/cache-tags";
import { invalidateTeamDashboardsForUsers } from "@/services/team-cache-invalidation";

export const GET = withApiAuthorization<{ params: Promise<{ id: string }> }>(undefined, async (_request, context, session) => {
  const { id } = await context.params;
  return NextResponse.json(await followUpService.list(id, session.user));
});

export const POST = withApiAuthorization<{ params: Promise<{ id: string }> }>(undefined, async (request, context, session) => {
  const { id } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return apiError("Invalid JSON body.", 400); }
  const parsed = followUpSchema.safeParse({ ...(body as object), leadId: id });
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }
  try {
    const result = await followUpService.create(parsed.data, session.user);
    invalidateAfterMutation(session.user.id, result.affectedUserIds);
    await invalidateTeamDashboardsForUsers(result.affectedUserIds);
    return NextResponse.json(result.followUp, { status: 201 });
  } catch (error) {
    return handleApiError(error, "Failed to schedule follow-up");
  }
});
