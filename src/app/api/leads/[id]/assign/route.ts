import { NextResponse } from "next/server";
import { withApiAuthorization, apiError } from "@/lib/api";
import { assignmentSchema } from "@/lib/validation";
import { leadService } from "@/services/lead.service";
import { mutateAndInvalidate } from "@/lib/cache-tags";
import { invalidateTeamDashboardsForUsers } from "@/services/team-cache-invalidation";

export const POST = withApiAuthorization<{ params: Promise<{ id: string }> }>("ADMIN", async (request, context, session) => {
  let body: unknown;
  try { body = await request.json(); } catch { return apiError("Invalid JSON body.", 400); }
  const parsed = assignmentSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { id } = await context.params;
  const result = await mutateAndInvalidate(
    session.user.id,
    () => leadService.assign(id, parsed.data.assignedUserId, session.user),
    (assignment) => assignment.affectedUserIds,
  );
  await invalidateTeamDashboardsForUsers(result.affectedUserIds);
  return NextResponse.json(result.lead);
});
