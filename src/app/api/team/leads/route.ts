import { NextResponse } from "next/server";
import { handleApiError, withPermissionAuthorization } from "@/lib/api";
import { Permission } from "@/lib/permissions";
import { parseListQuery } from "@/lib/query-builder";
import { leadService } from "@/services/lead.service";

export const GET = withPermissionAuthorization(Permission.VIEW_TEAM_LEADS, async (request, _context, session) => {
  try {
    const query = parseListQuery(new URL(request.url).searchParams);
    const result = await leadService.listTeamPage(session.user.id, query);
    return NextResponse.json(result);
  } catch (error) {
    return handleApiError(error, "Failed to load team leads.");
  }
});
