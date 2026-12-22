export enum Permission {
  CREATE_LEAD = "CREATE_LEAD",
  DELETE_LEAD = "DELETE_LEAD",
  ARCHIVE_LEAD = "ARCHIVE_LEAD",
  EXPORT_LEADS = "EXPORT_LEADS",
  MANAGE_TEAM = "MANAGE_TEAM",
  VIEW_TEAM_LEADS = "VIEW_TEAM_LEADS",
  VIEW_TEAM_DASHBOARD = "VIEW_TEAM_DASHBOARD",
}

export enum SalesPrivilege {
  JUNIOR = "JUNIOR",
  SENIOR = "SENIOR",
  MANAGER = "MANAGER",
}

export type PermissionUser = {
  role: string;
  salesPrivilege?: string | null;
};

const SALES_PRIVILEGE_PERMISSIONS: Record<SalesPrivilege, Permission[]> = {
  [SalesPrivilege.JUNIOR]: [],
  [SalesPrivilege.SENIOR]: [
    Permission.CREATE_LEAD,
    Permission.DELETE_LEAD,
    Permission.ARCHIVE_LEAD,
    Permission.EXPORT_LEADS,
  ],
  [SalesPrivilege.MANAGER]: [
    Permission.CREATE_LEAD,
    Permission.DELETE_LEAD,
    Permission.ARCHIVE_LEAD,
    Permission.EXPORT_LEADS,
    Permission.MANAGE_TEAM,
    Permission.VIEW_TEAM_LEADS,
    Permission.VIEW_TEAM_DASHBOARD,
  ],
};

export function formatSalesPrivilege(privilege: string | null | undefined): string {
  switch (privilege) {
    case SalesPrivilege.MANAGER:
      return "Manager";
    case SalesPrivilege.SENIOR:
      return "Senior";
    case SalesPrivilege.JUNIOR:
      return "Junior";
    default:
      return "-";
  }
}

export function isSalesManager(user: PermissionUser): boolean {
  return user.role === "SALES" && user.salesPrivilege === SalesPrivilege.MANAGER;
}

export function can(user: PermissionUser, permission: Permission): boolean {
  if (user.role === "ADMIN") return true;
  if (user.role === "SALES") {
    const privilege = (user.salesPrivilege ?? SalesPrivilege.JUNIOR) as SalesPrivilege;
    return SALES_PRIVILEGE_PERMISSIONS[privilege]?.includes(permission) ?? false;
  }
  return false;
}
