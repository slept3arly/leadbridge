import { unstable_cache } from "next/cache";
import { NextResponse } from "next/server";
import { handleApiError, withPermissionAuthorization } from "@/lib/api";
import { TAG } from "@/lib/cache-tags";
import { Permission } from "@/lib/permissions";
import { dashboardService } from "@/services/dashboard.service";

function getTeamDashboardCached(managerId: string, memberId?: string) {
  return unstable_cache(
    async () => dashboardService.team(managerId, memberId),
    [`dashboard-team-v2-${managerId}-${memberId ?? "all"}`],
    { tags: [TAG.TEAM_DASHBOARD(managerId)] },
  )();
}

export const GET = withPermissionAuthorization(Permission.VIEW_TEAM_DASHBOARD, async (request, _context, session) => {
  try {
    const memberId = new URL(request.url).searchParams.get("memberId") || undefined;
    const data = await getTeamDashboardCached(session.user.id, memberId);
    return NextResponse.json({ data });
  } catch (error) {
    return handleApiError(error, "Failed to load team dashboard.");
  }
});
