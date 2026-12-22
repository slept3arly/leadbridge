import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { withApiAuthorization, apiError, handleApiError } from "@/lib/api";
import { userSchema } from "@/lib/validation";
import { userService, normalizeAdminManagerId } from "@/services/user.service";
import { invalidateUserManagementCaches } from "@/lib/cache-tags";

export const GET = withApiAuthorization("ADMIN", async (request) => {
  const users = await userService.listPage(new URL(request.url).searchParams);
  return NextResponse.json(users);
});

export const POST = withApiAuthorization("ADMIN", async (request, _context, session) => {
  let body: unknown;
  try { body = await request.json(); } catch { return apiError("Invalid JSON body.", 400); }
  const parsed = userSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const { salesPrivilege, managerId, ...userData } = parsed.data;
    const resolvedPrivilege = userData.role === "SALES" ? (salesPrivilege ?? "JUNIOR") : null;
    const resolvedManagerId = normalizeAdminManagerId(userData.role, resolvedPrivilege, managerId) ?? null;

    if (resolvedManagerId) {
      await userService.assertValidManager(resolvedManagerId);
    }

    const created = await auth.api.createUser({
      headers: await headers(),
      body: userData,
    });

    const persisted = await userService.markCreated(created.user.id, session.user.id, {
      role: userData.role,
      salesPrivilege: resolvedPrivilege,
      managerId: resolvedManagerId,
    });
    invalidateUserManagementCaches([resolvedManagerId]);

    return NextResponse.json(
      {
        ...created,
        user: {
          ...created.user,
          salesPrivilege: persisted.salesPrivilege,
          managerId: persisted.managerId,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleApiError(error, "Failed to create user.");
  }
});
