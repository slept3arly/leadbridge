import { NextResponse } from "next/server";
import { withApiAuthorization, apiError } from "@/lib/api";
import { noteSchema } from "@/lib/validation";
import { noteService } from "@/services/note.service";
import { invalidateAfterMutation } from "@/lib/cache-tags";
import { invalidateTeamDashboardsForUsers } from "@/services/team-cache-invalidation";

export const PATCH = withApiAuthorization<{ params: Promise<{ id: string }> }>(undefined, async (request, context, session) => {
  let body: unknown;
  try { body = await request.json(); } catch { return apiError("Invalid JSON body.", 400); }
  const parsed = noteSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { id } = await context.params;
  const result = await noteService.update(id, { content: parsed.data.content, whatIDid: parsed.data.whatIDid, whatCustomerSaid: parsed.data.whatCustomerSaid }, session.user);
  invalidateAfterMutation(session.user.id, result.affectedUserIds);
  await invalidateTeamDashboardsForUsers(result.affectedUserIds);
  return NextResponse.json(result.note);
});

export const DELETE = withApiAuthorization<{ params: Promise<{ id: string }> }>(undefined, async (_request, context, session) => {
  const { id } = await context.params;
  const result = await noteService.remove(id, session.user);
  invalidateAfterMutation(session.user.id, result.affectedUserIds);
  await invalidateTeamDashboardsForUsers(result.affectedUserIds);
  return new NextResponse(null, { status: 204 });
});
