import type { ReactNode } from "react";
import { NavigationProvider } from "@/components/shared/navigation/NavigationProvider";
import { BottomNavigation } from "@/components/shared/navigation/BottomNavigation";

export function AppShell({
  children,
  role,
  salesCanExportLeads = false,
  salesCanManageTeam = false,
  surfaceClassName = "bg-[var(--color-surface-raised)]",
}: {
  children: ReactNode;
  role: "ADMIN" | "SALES";
  salesCanExportLeads?: boolean;
  salesCanManageTeam?: boolean;
  surfaceClassName?: string;
}) {
  return (
    <NavigationProvider role={role} salesCanExportLeads={salesCanExportLeads} salesCanManageTeam={salesCanManageTeam}>
      <div className={`min-h-screen p-4 pb-24 md:p-6 md:pb-24 ${surfaceClassName}`}>
        <div className="mx-auto w-full max-w-[1600px]">
          <main className="space-y-6">{children}</main>
        </div>
        <BottomNavigation />
      </div>
    </NavigationProvider>
  );
}
