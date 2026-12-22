import { prisma } from "@/lib/prisma";
import { invalidateTeamDashboard, type AffectedUserIds } from "@/lib/cache-tags";
import { extractUniqueManagerIds } from "@/services/team-dashboard-helpers";

/**
 * Resolve distinct managerIds for affected user IDs (e.g. previous and new
 * lead owners during reassignment) and invalidate each manager's team dashboard
 * cache tag. Keeps `src/lib/cache-tags.ts` pure and free of Prisma imports.
 */
export async function invalidateTeamDashboardsForUsers(affectedUserIds: AffectedUserIds): Promise<string[]> {
  const uniqueIds = Array.from(
    new Set(affectedUserIds.filter((id): id is string => Boolean(id))),
  );
  if (uniqueIds.length === 0) return [];

  const users = await prisma.user.findMany({
    where: { id: { in: uniqueIds } },
    select: { managerId: true },
  });
  const managerIds = extractUniqueManagerIds(users);
  for (const managerId of managerIds) {
    invalidateTeamDashboard(managerId);
  }
  return managerIds;
}
