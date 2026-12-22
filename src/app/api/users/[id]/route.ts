import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { withApiAuthorization, apiError, handleApiError } from "@/lib/api";
import { adminUserUpdateSchema } from "@/lib/validation";
import { userService } from "@/services/user.service";
import { invalidateUserManagementCaches } from "@/lib/cache-tags";
import { logger } from "@/lib/logger";

export const PATCH = withApiAuthorization<{ params: Promise<{ id: string }> }>("ADMIN", async (request, context, session) => {
  const { id } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return apiError("Invalid JSON body.", 400); }
  const parsed = adminUserUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const { password, ...updateData } = parsed.data;
    const { user: updated, affectedManagerIds } = await userService.updateAdminUser(id, updateData, session.user.id);

    if (password) {
      await auth.api.setUserPassword({
        headers: await headers(),
        body: { userId: id, newPassword: password },
      });
      logger.info(
        { event: "user.password_reset", actorId: session.user.id, targetUserId: id },
        "Admin reset user password",
      );
    }

    invalidateUserManagementCaches(affectedManagerIds);
    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error, "Failed to update user.");
  }
});
