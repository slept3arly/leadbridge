import { prisma } from "@/lib/prisma";
import { containsSearch, dateRange, listResult, pagination, parseListQuery } from "@/lib/query-builder";
import { ServiceError } from "@/lib/service-errors";
import { logger } from "@/lib/logger";
import { isSalesManager, SalesPrivilege } from "@/lib/permissions";
import {
  assertManagerCanTargetUser,
  normalizeAdminManagerId,
  type ManagedUserSnapshot,
  type UserActor,
} from "@/services/user-policy";

export {
  assertManagerCanTargetUser,
  normalizeAdminManagerId,
  type ManagedUserSnapshot,
  type UserActor,
};

export class UserService {
  async list() {
    return prisma.user.findMany({
      where: { isDeleted: false },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        salesPrivilege: true,
        managerId: true,
        active: true,
        createdAt: true,
      },
      orderBy: { name: "asc" },
    });
  }

  async listManagers() {
    return prisma.user.findMany({
      where: {
        role: "SALES",
        salesPrivilege: SalesPrivilege.MANAGER,
        active: true,
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
      },
      orderBy: { name: "asc" },
    });
  }

  async listAssignable() {
    return prisma.user.findMany({
      where: { active: true, isDeleted: false, role: "SALES" },
      select: {
        id: true,
        name: true,
      },
      orderBy: { name: "asc" },
    });
  }

  async getTeamMemberIds(managerId: string): Promise<string[]> {
    const members = await prisma.user.findMany({
      where: {
        managerId,
        role: "SALES",
        salesPrivilege: { in: [SalesPrivilege.SENIOR, SalesPrivilege.JUNIOR] },
        isDeleted: false,
      },
      select: { id: true },
    });
    return members.map((member) => member.id);
  }

  async assertValidManager(managerId: string, targetUserId?: string): Promise<void> {
    if (targetUserId && managerId === targetUserId) {
      throw new ServiceError("A user cannot be assigned as their own manager.", 400);
    }
    const manager = await prisma.user.findFirst({
      where: {
        id: managerId,
        role: "SALES",
        salesPrivilege: SalesPrivilege.MANAGER,
        active: true,
        isDeleted: false,
      },
      select: { id: true },
    });
    if (!manager) {
      throw new ServiceError("Selected manager must be an active Sales Manager.", 400);
    }
  }

  async stats() {
    const [admins, sales] = await Promise.all([
      prisma.user.count({ where: { role: "ADMIN", active: true, isDeleted: false } }),
      prisma.user.count({ where: { role: "SALES", active: true, isDeleted: false } }),
    ]);

    return { admins, sales };
  }

  async listPage(searchParams: URLSearchParams) {
    const query = parseListQuery(searchParams);
    const where: Record<string, unknown> = {
      isDeleted: query.filters.deleted?.includes("true") ?? false,
    };

    if (query.filters.role?.length) {
      where.role = { in: query.filters.role };
    }
    if (query.filters.salesPrivilege?.length) {
      where.salesPrivilege = query.filters.salesPrivilege[0];
    }
    if (query.filters.active?.length) {
      const val = query.filters.active[0];
      if (val === "true") where.active = true;
      else if (val === "false") where.active = false;
    }
    const searchFilter = containsSearch(["name", "email", "employeeCode"], query.search);
    if (searchFilter) where.OR = searchFilter.OR;
    const dateFilter = dateRange("createdAt", query);
    if (dateFilter) Object.assign(where, dateFilter);

    const orderBy: Record<string, "asc" | "desc">[] = [];
    if (query.sortBy === "name") {
      orderBy.push({ name: query.sortDirection });
    } else if (query.sortBy === "lastSeenAt") {
      orderBy.push({ lastSeenAt: query.sortDirection });
    } else {
      orderBy.push({ createdAt: query.sortDirection });
    }

    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy,
        ...pagination(query),
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          salesPrivilege: true,
          managerId: true,
          manager: { select: { id: true, name: true } },
          active: true,
          createdAt: true,
          lastLoginAt: true,
          lastSeenAt: true,
          _count: { select: { assignedLeads: true, teamMembers: true } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    const mapped = data.map(({ _count, ...user }) => ({
      ...user,
      assignedLeads: _count.assignedLeads,
      teamMemberCount: _count.teamMembers,
    }));

    return listResult(mapped, total, query);
  }

  async markCreated(
    id: string,
    createdById: string,
    options?: {
      role?: string;
      salesPrivilege?: "JUNIOR" | "SENIOR" | "MANAGER" | null;
      managerId?: string | null;
    },
  ) {
    const updated = await prisma.user.update({
      where: { id },
      data: {
        createdById,
        ...(options?.salesPrivilege !== undefined ? { salesPrivilege: options.salesPrivilege } : {}),
        ...(options?.managerId !== undefined ? { managerId: options.managerId } : {}),
      },
      select: {
        id: true,
        role: true,
        salesPrivilege: true,
        managerId: true,
        active: true,
      },
    });

    logger.info(
      {
        event: "user.created",
        actorId: createdById,
        targetUserId: id,
        after: {
          role: updated.role,
          salesPrivilege: updated.salesPrivilege,
          managerId: updated.managerId,
          active: updated.active,
        },
      },
      "User account created",
    );

    return updated;
  }

  async updateAdminUser(
    id: string,
    input: {
      name?: string;
      role?: "ADMIN" | "SALES";
      salesPrivilege?: "JUNIOR" | "SENIOR" | "MANAGER" | null;
      managerId?: string | null;
      active?: boolean;
    },
    actorId: string,
  ) {
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          role: true,
          salesPrivilege: true,
          managerId: true,
          active: true,
          isDeleted: true,
        },
      });
      if (!existing || existing.isDeleted) {
        throw new ServiceError("User not found.", 404);
      }

      const nextRole = input.role ?? existing.role;
      let nextPrivilege = input.salesPrivilege !== undefined ? input.salesPrivilege : existing.salesPrivilege;
      if (nextRole !== "SALES") {
        nextPrivilege = null;
      } else if (existing.role !== "SALES" && input.salesPrivilege === undefined) {
        nextPrivilege = SalesPrivilege.JUNIOR;
      } else if (!nextPrivilege) {
        nextPrivilege = SalesPrivilege.JUNIOR;
      }

      const isDemotingManager =
        existing.role === "SALES" &&
        existing.salesPrivilege === SalesPrivilege.MANAGER &&
        (nextRole !== "SALES" || nextPrivilege !== SalesPrivilege.MANAGER);

      if (isDemotingManager) {
        const assignedTeamCount = await tx.user.count({
          where: { managerId: id, isDeleted: false },
        });
        if (assignedTeamCount > 0) {
          throw new ServiceError(
            "Cannot demote or change the role of a Manager who still has assigned team members. Reassign or unassign them first.",
            409,
          );
        }
      }

      const normalizedManagerId = normalizeAdminManagerId(nextRole, nextPrivilege, input.managerId);
      const nextManagerId = normalizedManagerId !== undefined ? normalizedManagerId : existing.managerId;

      if (nextManagerId && (nextRole !== "SALES" || nextPrivilege === SalesPrivilege.MANAGER)) {
        throw new ServiceError("Admin and Manager accounts cannot be assigned a manager.", 400);
      }

      if (nextManagerId && nextManagerId !== existing.managerId) {
        if (nextManagerId === id) {
          throw new ServiceError("A user cannot be assigned as their own manager.", 400);
        }
        const manager = await tx.user.findFirst({
          where: {
            id: nextManagerId,
            role: "SALES",
            salesPrivilege: SalesPrivilege.MANAGER,
            active: true,
            isDeleted: false,
          },
          select: { id: true },
        });
        if (!manager) {
          throw new ServiceError("Selected manager must be an active Sales Manager.", 400);
        }
      }

      const updateData: {
        name?: string;
        role?: "ADMIN" | "SALES";
        salesPrivilege?: "JUNIOR" | "SENIOR" | "MANAGER" | null;
        managerId?: string | null;
        active?: boolean;
      } = {};
      if (input.name !== undefined) updateData.name = input.name;
      if (input.role !== undefined) updateData.role = nextRole;
      if (input.salesPrivilege !== undefined || input.role !== undefined) {
        updateData.salesPrivilege = nextPrivilege;
      }
      if (normalizedManagerId !== undefined) {
        updateData.managerId = normalizedManagerId;
      }
      if (input.active !== undefined) updateData.active = input.active;

      const updated = await tx.user.update({
        where: { id },
        data: updateData,
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          salesPrivilege: true,
          managerId: true,
          manager: { select: { id: true, name: true } },
          active: true,
          createdAt: true,
        },
      });

      return { existing, updated };
    });

    const { existing, updated } = result;
    const affectedManagerIds = Array.from(
      new Set([existing.managerId, updated.managerId].filter((mid): mid is string => Boolean(mid))),
    );

    if (existing.salesPrivilege !== updated.salesPrivilege || existing.role !== updated.role) {
      logger.info(
        {
          event: "user.privilege_changed",
          actorId,
          targetUserId: id,
          before: { role: existing.role, salesPrivilege: existing.salesPrivilege },
          after: { role: updated.role, salesPrivilege: updated.salesPrivilege },
        },
        "User role or privilege updated",
      );
    }
    if (existing.active !== updated.active) {
      logger.info(
        {
          event: updated.active ? "user.activated" : "user.deactivated",
          actorId,
          targetUserId: id,
          before: { active: existing.active },
          after: { active: updated.active },
        },
        updated.active ? "User account activated" : "User account deactivated",
      );
    }
    if (existing.managerId !== updated.managerId) {
      logger.info(
        {
          event: "user.manager_changed",
          actorId,
          targetUserId: id,
          before: { managerId: existing.managerId },
          after: { managerId: updated.managerId },
        },
        "User manager assignment updated",
      );
    }

    return { user: updated, affectedManagerIds };
  }

  async listTeamPage(managerId: string, searchParams: URLSearchParams) {
    const query = parseListQuery(searchParams);
    const requestedPrivilege = query.filters.salesPrivilege?.filter(
      (value): value is "JUNIOR" | "SENIOR" => value === "JUNIOR" || value === "SENIOR",
    );

    const where: Record<string, unknown> = {
      managerId,
      role: "SALES",
      isDeleted: false,
      salesPrivilege: requestedPrivilege?.length
        ? { in: requestedPrivilege }
        : { in: [SalesPrivilege.SENIOR, SalesPrivilege.JUNIOR] },
    };

    if (query.filters.active?.length) {
      const val = query.filters.active[0];
      if (val === "true") where.active = true;
      else if (val === "false") where.active = false;
    }

    const searchFilter = containsSearch(["name", "email", "employeeCode"], query.search);
    if (searchFilter) where.OR = searchFilter.OR;

    const dateFilter = dateRange("createdAt", query);
    if (dateFilter) Object.assign(where, dateFilter);

    const orderBy: Record<string, "asc" | "desc">[] = [];
    if (query.sortBy === "name") {
      orderBy.push({ name: query.sortDirection });
    } else if (query.sortBy === "lastSeenAt") {
      orderBy.push({ lastSeenAt: query.sortDirection });
    } else if (query.sortBy === "updatedAt") {
      orderBy.push({ updatedAt: query.sortDirection });
    } else {
      orderBy.push({ createdAt: query.sortDirection });
    }

    const [data, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy,
        ...pagination(query),
        select: {
          id: true,
          name: true,
          email: true,
          salesPrivilege: true,
          active: true,
          createdAt: true,
          updatedAt: true,
          lastLoginAt: true,
          lastSeenAt: true,
          _count: { select: { assignedLeads: { where: { isDeleted: false } } } },
        },
      }),
      prisma.user.count({ where }),
    ]);

    const mapped = data.map(({ _count, ...user }) => ({
      ...user,
      assignedLeads: _count.assignedLeads,
    }));

    return listResult(mapped, total, query);
  }

  async getTeamMember(managerId: string, id: string) {
    const member = await prisma.user.findFirst({
      where: {
        id,
        managerId,
        role: "SALES",
        salesPrivilege: { in: [SalesPrivilege.SENIOR, SalesPrivilege.JUNIOR] },
        isDeleted: false,
      },
      select: {
        id: true,
        name: true,
        email: true,
        salesPrivilege: true,
        active: true,
        createdAt: true,
        updatedAt: true,
        lastLoginAt: true,
        lastSeenAt: true,
        _count: { select: { assignedLeads: { where: { isDeleted: false } } } },
      },
    });
    if (!member) {
      throw new ServiceError("Team member not found or access denied.", 404);
    }
    const { _count, ...rest } = member;
    return { ...rest, assignedLeads: _count.assignedLeads };
  }

  async updateTeamMember(
    id: string,
    input: {
      name?: string;
      salesPrivilege?: "JUNIOR" | "SENIOR";
      active?: boolean;
    },
    actor: UserActor,
  ) {
    if (!isSalesManager(actor)) {
      throw new ServiceError("Only sales managers can manage team members.", 403);
    }
    if (id === actor.id) {
      throw new ServiceError("Managers cannot modify their own account through team management.", 403);
    }

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { id },
        select: {
          id: true,
          name: true,
          role: true,
          salesPrivilege: true,
          managerId: true,
          active: true,
          isDeleted: true,
        },
      });
      if (!existing) {
        throw new ServiceError("Team member not found or access denied.", 404);
      }

      assertManagerCanTargetUser(actor, existing);

      const updateData: { name?: string; salesPrivilege?: "JUNIOR" | "SENIOR"; active?: boolean } = {};
      if (input.name !== undefined) updateData.name = input.name;
      if (input.salesPrivilege !== undefined) updateData.salesPrivilege = input.salesPrivilege;
      if (input.active !== undefined) updateData.active = input.active;

      const updatedResult = await tx.user.updateMany({
        where: {
          id,
          managerId: actor.id,
          role: "SALES",
          salesPrivilege: { in: [SalesPrivilege.SENIOR, SalesPrivilege.JUNIOR] },
          isDeleted: false,
        },
        data: updateData,
      });
      if (updatedResult.count !== 1) {
        throw new ServiceError("Team member changed concurrently or is no longer assigned to you.", 409);
      }

      const updated = await tx.user.findUniqueOrThrow({
        where: { id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          salesPrivilege: true,
          managerId: true,
          active: true,
          createdAt: true,
        },
      });

      return { existing, updated };
    });

    const { existing, updated } = result;
    if (existing.salesPrivilege !== updated.salesPrivilege) {
      logger.info(
        {
          event: "user.privilege_changed",
          actorId: actor.id,
          targetUserId: id,
          before: { salesPrivilege: existing.salesPrivilege },
          after: { salesPrivilege: updated.salesPrivilege },
        },
        "Manager updated team member privilege",
      );
    }
    if (existing.active !== updated.active) {
      logger.info(
        {
          event: updated.active ? "user.activated" : "user.deactivated",
          actorId: actor.id,
          targetUserId: id,
          before: { active: existing.active },
          after: { active: updated.active },
        },
        updated.active ? "Manager activated team member" : "Manager deactivated team member",
      );
    }

    return { user: updated, affectedManagerIds: [actor.id] };
  }
}

export const userService = new UserService();
