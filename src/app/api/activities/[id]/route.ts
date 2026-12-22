import { NextResponse } from "next/server";
import { withApiAuthorization, apiError, handleApiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { validateActivityOutcomePatch } from "@/lib/validation";
import { invalidateAfterMutation } from "@/lib/cache-tags";
import { invalidateTeamDashboardsForUsers } from "@/services/team-cache-invalidation";
import { z } from "zod";
import { activityReasonSchema } from "@/lib/validation";
import { ACTIVITY_INTEREST_VALUES } from "@/lib/activity-options";

const updateActivitySchema = z.object({
  action: z.enum(["CALL", "WHATSAPP"]).optional(),
  response: z.enum(["PICKED_UP", "NOT_PICKED_UP", "INVALID_NUMBER", "SWITCHED_OFF", "REPLIED", "NOT_REPLIED", "NO_RESPONSE"]).optional(),
  interest: z.enum(ACTIVITY_INTEREST_VALUES).nullable().optional(),
  reason: activityReasonSchema.nullable().optional(),
  notes: z.string().trim().max(10000).nullable().optional(),
});

export const PATCH = withApiAuthorization<{ params: Promise<{ id: string }> }>(undefined, async (request, context, session) => {
  let body: unknown;
  try { body = await request.json(); } catch { return apiError("Invalid JSON body.", 400); }

  const parsed = updateActivitySchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const { id } = await context.params;

  const entry = await prisma.activityEntry.findUnique({
    where: { id },
    select: { id: true, eventId: true, type: true, action: true, response: true, interest: true, reason: true, message: true },
  });
  if (!entry) return apiError("Activity not found.", 404);

  const event = await prisma.activityEvent.findUnique({
    where: { id: entry.eventId },
    select: { id: true, leadId: true, actorId: true },
  });
  if (!event) return apiError("Activity event not found.", 404);

  if (entry.type !== "CALL" && entry.type !== "WHATSAPP") {
    return apiError("Only interaction activities can be edited.", 400);
  }

  const lead = await prisma.lead.findFirst({
    where: { id: event.leadId, isDeleted: false, assignedUserId: session.user.id },
    select: { id: true },
  });
  if (!lead) return apiError("Lead not found or access denied.", 404);

  const data = parsed.data;

  const outcomeValidation = validateActivityOutcomePatch({
    action: entry.action ?? entry.type,
    response: entry.response,
    interest: entry.interest,
    reason: entry.reason,
  }, data);
  if (outcomeValidation && !outcomeValidation.success) {
    return NextResponse.json({ error: outcomeValidation.error.flatten() }, { status: 400 });
  }

  const resultingAction = data.action ?? entry.action ?? entry.type;
  const resultingResponse = data.response ?? entry.response ?? "NO_RESPONSE";
  const resultingInterest = data.interest !== undefined ? data.interest : entry.interest;
  const resultingReason = resultingInterest === "NOT_INTERESTED" ? (data.reason !== undefined ? data.reason : entry.reason) : null;
  if (data.interest === "NOT_INTERESTED" && !resultingReason) return NextResponse.json({ error: { fieldErrors: { reason: ["Select a reason when the lead is not interested."] } } }, { status: 400 });
  if (resultingInterest !== "NOT_INTERESTED" && data.reason != null) return NextResponse.json({ error: { fieldErrors: { reason: ["Reason is only allowed when interest is not interested."] } } }, { status: 400 });

  const updateData: Record<string, unknown> = {};
  if (data.action !== undefined) updateData.action = data.action;
  if (data.response !== undefined) updateData.response = data.response;
  if (data.interest !== undefined) updateData.interest = data.interest;
  if (data.reason !== undefined || data.interest !== undefined) updateData.reason = resultingReason;

  if (data.action || data.response || data.interest !== undefined || data.reason !== undefined || data.notes !== undefined) {
    const responseLabel = resultingResponse.replaceAll("_", " ");
    const interestLabel = resultingInterest ? ` (${resultingInterest.replaceAll("_", " ")})` : "";
    updateData.message = data.notes || `${resultingAction} - ${responseLabel}${interestLabel}`;
  }

  try {
    const updated = await prisma.activityEntry.update({
      where: { id },
      data: updateData,
      include: { event: { include: { actor: { select: { id: true, name: true } } } } },
    });
    invalidateAfterMutation(session.user.id);
    await invalidateTeamDashboardsForUsers([session.user.id, event.actorId]);
    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error, "Failed to update activity");
  }
});
