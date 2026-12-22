import type { ReactNode } from "react";
import {
  LayoutDashboard,
  ContactRound,
  Building2,
  UserCog,
  Settings,
  BarChart3,
  Cable,
  ClipboardList,
  CircleUser,
  Download,
  Users,
} from "lucide-react";

const iconProps = { size: 22, strokeWidth: 1.5 };

export type NavItem = {
  href: string;
  label: string;
  icon?: ReactNode;
};

export type NavGroup = {
  title: string;
  items: NavItem[];
};

export function flattenNav(groups: NavGroup[]): NavItem[] {
  return groups.flatMap((g) => g.items);
}

export const adminPrimaryOrder = [
  "/admin",
  "/admin/leads",
  "/admin/reports",
];

export const salesPrimaryOrder = [
  "/sales",
  "/sales/my-leads",
  "/sales/tasks",
  "/sales/exports",
  "/sales/profile",
];

export const salesManagerPrimaryOrder = [
  "/sales",
  "/sales/my-leads",
  "/sales/tasks",
  "/sales/team",
  "/sales/exports",
  "/sales/profile",
];

export const adminNavigation: NavGroup[] = [
  {
    title: "Dashboard",
    items: [
      { href: "/admin", label: "Dashboard", icon: <LayoutDashboard {...iconProps} /> },
    ],
  },
  {
    title: "Leads",
    items: [
      { href: "/admin/leads", label: "Leads", icon: <ContactRound {...iconProps} /> },
    ],
  },
  {
    title: "Analytics",
    items: [
      { href: "/admin/reports", label: "Reports", icon: <BarChart3 {...iconProps} /> },
    ],
  },
  {
    title: "More",
    items: [
      { href: "/admin/connectors", label: "Connectors", icon: <Cable {...iconProps} /> },
      { href: "/admin/users", label: "User Administration", icon: <UserCog {...iconProps} /> },
      { href: "/admin/providers", label: "Providers", icon: <Building2 {...iconProps} /> },
      { href: "/admin/exports", label: "Exports", icon: <Download {...iconProps} /> },
      { href: "/admin/settings", label: "Settings", icon: <Settings {...iconProps} /> },
    ],
  },
];

export function getNavigation(
  role: "ADMIN" | "SALES",
  salesCanExportLeads = false,
  salesCanManageTeam = false,
): NavGroup[] {
  if (role === "ADMIN") return adminNavigation;
  if (!salesCanExportLeads && !salesCanManageTeam) return salesNavigation;
  return salesNavigation.map((group) => {
    if (group.title !== "Sales") return group;
    const extra: NavItem[] = [];
    if (salesCanManageTeam) {
      extra.push({ href: "/sales/team", label: "Team", icon: <Users {...iconProps} /> });
    }
    if (salesCanExportLeads) {
      extra.push({ href: "/sales/exports", label: "Exports", icon: <Download {...iconProps} /> });
    }
    return { ...group, items: [...group.items, ...extra] };
  });
}

export const salesNavigation: NavGroup[] = [
  {
    title: "Dashboard",
    items: [
      { href: "/sales", label: "Dashboard", icon: <LayoutDashboard {...iconProps} /> },
    ],
  },
  {
    title: "Sales",
    items: [
      { href: "/sales/my-leads", label: "My Leads", icon: <ContactRound {...iconProps} /> },
      { href: "/sales/tasks", label: "Attention\nCenter", icon: <ClipboardList {...iconProps} /> },
    ],
  },
  {
    title: "Account",
    items: [
      { href: "/sales/profile", label: "Profile", icon: <CircleUser {...iconProps} /> },
    ],
  },
];
