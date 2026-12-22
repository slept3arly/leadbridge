import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { hashPassword } from "better-auth/crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { apiError, handleApiError, withPermissionAuthorization } from "@/lib/api";
import { invalidateUserManagementCaches } from "@/lib/cache-tags";
import { logger } from "@/lib/logger";
import { Permission } from "@/lib/permissions";
import { managerTeamMemberCreateSchema } from "@/lib/validation";
import { userService } from "@/services/user.service";

export const GET = withPermissionAuthorization(Permission.MANAGE_TEAM, async (request, _context, session) => {
  try {
    const team = await userService.listTeamPage(session.user.id, new URL(request.url).searchParams);
    return NextResponse.json(team);
  } catch (error) {
    return handleApiError(error, "Failed to load team members.");
  }
});

export const POST = withPermissionAuthorization(Permission.MANAGE_TEAM, async (request, _context, session) => {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("Invalid JSON body.", 400);
  }

  const parsed = managerTeamMemberCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const name = parsed.data.name.trim();
  const email = parsed.data.email.trim().toLowerCase();
  const salesPrivilege = parsed.data.salesPrivilege;

  try {
    const passwordHash = await hashPassword(parsed.data.password);
    const userId = randomUUID();

    const created = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({ where: { email }, select: { id: true } });
      if (existing) {
        return null;
      }

      const user = await tx.user.create({
        data: {
          id: userId,
          name,
          email,
          role: "SALES",
          salesPrivilege,
          managerId: session.user.id,
          createdById: session.user.id,
          active: true,
          accounts: {
            create: {
              id: randomUUID(),
              accountId: userId,
              providerId: "credential",
              password: passwordHash,
            },
          },
        },
        select: {
          id: true,
          name: true,
          email: true,
          salesPrivilege: true,
          active: true,
          managerId: true,
          createdAt: true,
          updatedAt: true,
        },
      });
      return user;
    });

    if (!created) {
      return apiError("An account with this email already exists.", 409);
    }

    logger.info(
      {
        event: "user.created",
        actorId: session.user.id,
        targetUserId: created.id,
        after: {
          role: "SALES",
          salesPrivilege: created.salesPrivilege,
          managerId: created.managerId,
          active: created.active,
        },
      },
      "Manager created team member account",
    );

    invalidateUserManagementCaches([session.user.id]);

    return NextResponse.json({ user: created }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return apiError("An account with this email already exists.", 409);
    }
    return handleApiError(error, "Failed to create team member.");
  }
});
